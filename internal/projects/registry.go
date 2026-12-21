package projects

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
)

//go:embed projects.example.json
var defaultRegistry []byte

var AppColors = map[string]bool{"blue": true, "violet": true, "pink": true, "orange": true, "teal": true, "indigo": true, "cyan": true, "brown": true}

var requiredActions = []string{"up", "stop", "restart", "down"}

type Project struct {
	Name    string              `json:"name"`
	Color   string              `json:"color,omitempty"`
	Dir     string              `json:"dir"`
	Actions map[string][]string `json:"actions"`
	Extra   map[string][]string `json:"extra,omitempty"`
}

func (p Project) Validate() error {
	if p.Name == "" {
		return errors.New("project name is empty")
	}
	if p.Dir == "" {
		return fmt.Errorf("project %s: dir is empty", p.Name)
	}
	for _, action := range requiredActions {
		if len(p.Actions[action]) == 0 {
			return fmt.Errorf("project %s: missing action %q", p.Name, action)
		}
	}
	for label, argv := range p.Extra {
		if len(argv) == 0 {
			return fmt.Errorf("project %s: extra %q has empty argv", p.Name, label)
		}
	}
	return nil
}

func (p Project) ExtraLabels() []string {
	labels := make([]string, 0, len(p.Extra))
	for label := range p.Extra {
		labels = append(labels, label)
	}
	sort.Strings(labels)
	return labels
}

func Parse(data []byte) ([]Project, error) {
	var list []Project
	if err := json.Unmarshal(data, &list); err != nil {
		return nil, fmt.Errorf("parse project registry: %w", err)
	}
	seen := map[string]bool{}
	for i := range list {
		project := list[i]
		if !AppColors[project.Color] {
			list[i].Color = ""
		}
		if err := project.Validate(); err != nil {
			return nil, err
		}
		if seen[project.Name] {
			return nil, fmt.Errorf("duplicate project %s", project.Name)
		}
		seen[project.Name] = true
	}
	return list, nil
}

func DefaultPath() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".config", "docker-panel", "projects.json"), nil
}

func EnsureFile(path string) error {
	if _, err := os.Stat(path); err == nil {
		return nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, defaultRegistry, 0o644)
}

func Load(path string) ([]Project, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return Parse(data)
}

func Find(list []Project, name string) (Project, bool) {
	for _, project := range list {
		if project.Name == name {
			return project, true
		}
	}
	return Project{}, false
}
