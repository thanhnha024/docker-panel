package dockercli

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os/exec"
	"strings"
)

const engineContext = "default"

type ExecFunc func(ctx context.Context, name string, args ...string) ([]byte, error)

type Client struct {
	Exec ExecFunc
}

func NewClient() *Client {
	return &Client{Exec: runCommand}
}

func runCommand(ctx context.Context, name string, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		message := strings.TrimSpace(stderr.String())
		if message == "" {
			message = err.Error()
		}
		return stdout.Bytes(), errors.New(message)
	}
	return stdout.Bytes(), nil
}

func DockerArgs(args ...string) []string {
	return append([]string{"--context", engineContext}, args...)
}

func Command(ctx context.Context, args ...string) *exec.Cmd {
	return exec.CommandContext(ctx, "docker", DockerArgs(args...)...)
}

func (c *Client) docker(ctx context.Context, args ...string) ([]byte, error) {
	return c.Exec(ctx, "docker", DockerArgs(args...)...)
}

// --- Queries ---

func (c *Client) ListContainers(ctx context.Context) ([]Container, error) {
	out, err := c.docker(ctx, "ps", "-a", "--format", "{{json .}}")
	if err != nil {
		return nil, err
	}
	return ParseContainers(out)
}

func (c *Client) Stats(ctx context.Context) ([]Stat, error) {
	out, err := c.docker(ctx, "stats", "--no-stream", "--format", "{{json .}}")
	if err != nil {
		return nil, err
	}
	return ParseStats(out)
}

func (c *Client) DiskUsage(ctx context.Context) ([]DiskUsage, error) {
	out, err := c.docker(ctx, "system", "df", "--format", "{{json .}}")
	if err != nil {
		return nil, err
	}
	return ParseDiskUsage(out)
}

func (c *Client) Engine(ctx context.Context) EngineStatus {
	status := EngineStatus{}
	service, _ := c.Exec(ctx, "systemctl", "is-active", "docker")
	status.Service = strings.TrimSpace(string(service))
	if status.Service == "" {
		status.Service = "unknown"
	}
	version, err := c.docker(ctx, "info", "--format", "{{.ServerVersion}}")
	if err != nil {
		status.Error = err.Error()
		return status
	}
	status.Version = strings.TrimSpace(string(version))
	return status
}

// --- Container actions ---

var containerActions = map[string]bool{"start": true, "stop": true, "restart": true}

func (c *Client) ContainerAction(ctx context.Context, action, id string) (string, error) {
	if !containerActions[action] {
		return "", fmt.Errorf("unsupported container action %q", action)
	}
	if !ValidName(id) {
		return "", fmt.Errorf("invalid container id %q", id)
	}
	out, err := c.docker(ctx, action, id)
	return strings.TrimSpace(string(out)), err
}

// --- Prune ---

var pruneCommands = map[string][]string{
	"containers": {"container", "prune", "-f"},
	"images":     {"image", "prune", "-f"},
	"builder":    {"builder", "prune", "-f"},
}

func (c *Client) Prune(ctx context.Context, kind string) (string, error) {
	args, ok := pruneCommands[kind]
	if !ok {
		return "", fmt.Errorf("unsupported prune target %q", kind)
	}
	out, err := c.docker(ctx, args...)
	return strings.TrimSpace(string(out)), err
}

// --- Logs ---

func (c *Client) LogsTail(ctx context.Context, id string, tail int) (string, error) {
	if !ValidName(id) {
		return "", fmt.Errorf("invalid container id %q", id)
	}
	out, err := Command(ctx, "logs", "--tail", fmt.Sprint(tail), "--timestamps", id).CombinedOutput()
	return string(out), err
}

func LogsFollowCommand(ctx context.Context, id string) (*exec.Cmd, error) {
	if !ValidName(id) {
		return nil, fmt.Errorf("invalid container id %q", id)
	}
	return Command(ctx, "logs", "-f", "--tail", "0", "--timestamps", id), nil
}

func EventsCommand(ctx context.Context) *exec.Cmd {
	return Command(ctx, "events", "--format", "{{json .}}",
		"--filter", "type=container",
		"--filter", "event=die",
		"--filter", "event=health_status",
		"--filter", "event=kill",
		"--filter", "event=stop")
}
