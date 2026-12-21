package dockercli

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

const composeProjectLabel = "com.docker.compose.project"

var exitCodePattern = regexp.MustCompile(`Exited \((-?\d+)\)`)

type psLine struct {
	ID     string `json:"ID"`
	Names  string `json:"Names"`
	Image  string `json:"Image"`
	State  string `json:"State"`
	Status string `json:"Status"`
	Ports  string `json:"Ports"`
	Labels string `json:"Labels"`
}

type statsLine struct {
	ID       string `json:"ID"`
	Name     string `json:"Name"`
	CPUPerc  string `json:"CPUPerc"`
	MemPerc  string `json:"MemPerc"`
	MemUsage string `json:"MemUsage"`
}

type dfLine struct {
	Type        string `json:"Type"`
	TotalCount  string `json:"TotalCount"`
	Active      string `json:"Active"`
	Size        string `json:"Size"`
	Reclaimable string `json:"Reclaimable"`
}

// --- JSON lines ---

func forEachJSONLine(data []byte, handle func(line []byte) error) error {
	scanner := bufio.NewScanner(bytes.NewReader(data))
	scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		if err := handle(line); err != nil {
			return err
		}
	}
	return scanner.Err()
}

// --- Containers ---

func ParseContainers(data []byte) ([]Container, error) {
	containers := []Container{}
	err := forEachJSONLine(data, func(line []byte) error {
		var raw psLine
		if err := json.Unmarshal(line, &raw); err != nil {
			return fmt.Errorf("parse docker ps line: %w", err)
		}
		container := Container{
			ID:       raw.ID,
			Name:     firstName(raw.Names),
			Image:    raw.Image,
			State:    raw.State,
			Status:   raw.Status,
			Health:   parseHealth(raw.Status),
			ExitCode: parseExitCode(raw.Status),
			Project:  LabelValue(raw.Labels, composeProjectLabel),
			Ports:    ParsePorts(raw.Ports),
		}
		container.Color = ContainerColor(container)
		containers = append(containers, container)
		return nil
	})
	return containers, err
}

func firstName(names string) string {
	if idx := strings.Index(names, ","); idx >= 0 {
		return names[:idx]
	}
	return names
}

func parseHealth(status string) string {
	switch {
	case strings.Contains(status, "(unhealthy)"):
		return "unhealthy"
	case strings.Contains(status, "(healthy)"):
		return "healthy"
	case strings.Contains(status, "(health: starting)"):
		return "starting"
	}
	return ""
}

func parseExitCode(status string) int {
	match := exitCodePattern.FindStringSubmatch(status)
	if match == nil {
		return -1
	}
	code, err := strconv.Atoi(match[1])
	if err != nil {
		return -1
	}
	return code
}

func LabelValue(labels, key string) string {
	prefix := key + "="
	for rest := labels; rest != ""; {
		var part string
		if idx := strings.Index(rest, ","); idx >= 0 {
			part, rest = rest[:idx], rest[idx+1:]
		} else {
			part, rest = rest, ""
		}
		if strings.HasPrefix(part, prefix) {
			return strings.TrimPrefix(part, prefix)
		}
	}
	return ""
}

func ContainerColor(c Container) string {
	switch c.State {
	case "running":
		switch c.Health {
		case "unhealthy":
			return "red"
		case "starting":
			return "yellow"
		}
		return "green"
	case "restarting":
		return "red"
	case "exited", "dead":
		if c.ExitCode > 0 {
			return "red"
		}
		return "grey"
	case "created", "paused":
		return "grey"
	}
	return "yellow"
}

// --- Ports ---

func ParsePorts(raw string) []Port {
	ports := []Port{}
	seen := map[string]bool{}
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		arrow := strings.Index(part, "->")
		if arrow < 0 {
			continue
		}
		left, right := part[:arrow], part[arrow+2:]
		colon := strings.LastIndex(left, ":")
		if colon < 0 || strings.Contains(left[colon+1:], "-") || strings.Contains(right, "-") {
			continue
		}
		slash := strings.Index(right, "/")
		if slash < 0 {
			continue
		}
		hostPort, errHost := strconv.Atoi(left[colon+1:])
		containerPort, errContainer := strconv.Atoi(right[:slash])
		if errHost != nil || errContainer != nil {
			continue
		}
		proto := right[slash+1:]
		key := fmt.Sprintf("%d/%s", hostPort, proto)
		if seen[key] {
			continue
		}
		seen[key] = true
		port := Port{HostPort: hostPort, ContainerPort: containerPort, Proto: proto}
		if proto == "tcp" {
			port.URL = fmt.Sprintf("http://localhost:%d", hostPort)
		}
		ports = append(ports, port)
	}
	return ports
}

// --- Stats ---

func ParseStats(data []byte) ([]Stat, error) {
	stats := []Stat{}
	err := forEachJSONLine(data, func(line []byte) error {
		var raw statsLine
		if err := json.Unmarshal(line, &raw); err != nil {
			return fmt.Errorf("parse docker stats line: %w", err)
		}
		used := strings.TrimSpace(strings.SplitN(raw.MemUsage, "/", 2)[0])
		stats = append(stats, Stat{
			ID:         raw.ID,
			Name:       raw.Name,
			CPUPercent: parsePercent(raw.CPUPerc),
			MemPercent: parsePercent(raw.MemPerc),
			MemBytes:   ParseBytes(used),
			MemUsage:   raw.MemUsage,
		})
		return nil
	})
	return stats, err
}

func parsePercent(value string) float64 {
	number, err := strconv.ParseFloat(strings.TrimSuffix(strings.TrimSpace(value), "%"), 64)
	if err != nil {
		return 0
	}
	return number
}

var byteUnits = []struct {
	suffix     string
	multiplier float64
}{
	{"KiB", 1 << 10}, {"MiB", 1 << 20}, {"GiB", 1 << 30}, {"TiB", 1 << 40},
	{"kB", 1e3}, {"KB", 1e3}, {"MB", 1e6}, {"GB", 1e9}, {"TB", 1e12},
	{"B", 1},
}

func ParseBytes(value string) int64 {
	value = strings.TrimSpace(value)
	for _, unit := range byteUnits {
		if strings.HasSuffix(value, unit.suffix) {
			number, err := strconv.ParseFloat(strings.TrimSpace(strings.TrimSuffix(value, unit.suffix)), 64)
			if err != nil {
				return 0
			}
			return int64(number * unit.multiplier)
		}
	}
	return 0
}

// --- Disk usage ---

func ParseDiskUsage(data []byte) ([]DiskUsage, error) {
	usage := []DiskUsage{}
	err := forEachJSONLine(data, func(line []byte) error {
		var raw dfLine
		if err := json.Unmarshal(line, &raw); err != nil {
			return fmt.Errorf("parse docker system df line: %w", err)
		}
		usage = append(usage, DiskUsage{
			Type:        raw.Type,
			Total:       raw.TotalCount,
			Active:      raw.Active,
			Size:        raw.Size,
			Reclaimable: raw.Reclaimable,
		})
		return nil
	})
	return usage, err
}
