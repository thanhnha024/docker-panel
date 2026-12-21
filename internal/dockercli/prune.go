package dockercli

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
)

type DanglingImage struct {
	ID      string `json:"id"`
	Size    string `json:"size"`
	Created string `json:"created"`
}

type imageLine struct {
	ID           string `json:"ID"`
	Size         string `json:"Size"`
	CreatedSince string `json:"CreatedSince"`
}

// --- Prune commands ---

var pruneCommands = map[string][]string{
	"images":  {"image", "prune", "-f"},
	"builder": {"builder", "prune", "-f"},
}

func (c *Client) Prune(ctx context.Context, kind string) (string, error) {
	args, ok := pruneCommands[kind]
	if !ok {
		return "", fmt.Errorf("unsupported prune target %q", kind)
	}
	out, err := c.docker(ctx, args...)
	return strings.TrimSpace(string(out)), err
}

// --- Container removal ---

func (c *Client) RemoveContainers(ctx context.Context, ids []string) (string, error) {
	if len(ids) == 0 {
		return "", fmt.Errorf("no containers to remove")
	}
	for _, id := range ids {
		if !ValidName(id) {
			return "", fmt.Errorf("invalid container id %q", id)
		}
	}
	out, err := c.docker(ctx, append([]string{"rm"}, ids...)...)
	return strings.TrimSpace(string(out)), err
}

// --- Dangling images ---

func (c *Client) DanglingImages(ctx context.Context) ([]DanglingImage, error) {
	out, err := c.docker(ctx, "images", "--filter", "dangling=true", "--format", "{{json .}}")
	if err != nil {
		return nil, err
	}
	return ParseDanglingImages(out)
}

func ParseDanglingImages(data []byte) ([]DanglingImage, error) {
	images := []DanglingImage{}
	err := forEachJSONLine(data, func(line []byte) error {
		var raw imageLine
		if err := json.Unmarshal(line, &raw); err != nil {
			return fmt.Errorf("parse docker images line: %w", err)
		}
		images = append(images, DanglingImage{ID: raw.ID, Size: raw.Size, Created: raw.CreatedSince})
		return nil
	})
	return images, err
}
