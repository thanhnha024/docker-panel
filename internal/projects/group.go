package projects

import (
	"fmt"
	"sort"

	"docker-panel/internal/dockercli"
)

const StandaloneName = "Standalone"

type Group struct {
	Name       string                `json:"name"`
	Dir        string                `json:"dir,omitempty"`
	AppColor   string                `json:"appColor,omitempty"`
	Registered bool                  `json:"registered"`
	Standalone bool                  `json:"standalone"`
	Color      string                `json:"color"`
	State      string                `json:"state"`
	Running    int                   `json:"running"`
	Total      int                   `json:"total"`
	Extra      []string              `json:"extra"`
	Containers []dockercli.Container `json:"containers"`
}

// --- Grouping ---

func Build(containers []dockercli.Container, registry []Project) []Group {
	byProject := map[string][]dockercli.Container{}
	for _, container := range containers {
		key := container.Project
		if key == "" {
			key = StandaloneName
		}
		byProject[key] = append(byProject[key], container)
	}

	groups := []Group{}
	registered := map[string]bool{}
	for _, project := range registry {
		registered[project.Name] = true
		group := newGroup(project.Name, byProject[project.Name])
		group.Dir = project.Dir
		group.AppColor = project.Color
		group.Registered = true
		group.Extra = project.ExtraLabels()
		groups = append(groups, group)
	}

	extraNames := []string{}
	for name := range byProject {
		if !registered[name] && name != StandaloneName {
			extraNames = append(extraNames, name)
		}
	}
	sort.Strings(extraNames)
	for _, name := range extraNames {
		groups = append(groups, newGroup(name, byProject[name]))
	}

	if standalone, ok := byProject[StandaloneName]; ok {
		group := newGroup(StandaloneName, standalone)
		group.Standalone = true
		groups = append(groups, group)
	}
	return groups
}

func newGroup(name string, containers []dockercli.Container) Group {
	sort.Slice(containers, func(i, j int) bool { return containers[i].Name < containers[j].Name })
	group := Group{Name: name, Containers: containers, Extra: []string{}, Total: len(containers)}
	if group.Containers == nil {
		group.Containers = []dockercli.Container{}
	}
	for _, container := range containers {
		if container.State == "running" {
			group.Running++
		}
	}
	group.Color = AggregateColor(containers)
	group.State = describeState(group)
	return group
}

// --- Aggregate color ---

func AggregateColor(containers []dockercli.Container) string {
	if len(containers) == 0 {
		return "grey"
	}
	green, grey := 0, 0
	for _, container := range containers {
		switch container.Color {
		case "red":
			return "red"
		case "green":
			green++
		case "grey":
			grey++
		}
	}
	switch {
	case green == len(containers):
		return "green"
	case grey == len(containers):
		return "grey"
	}
	return "yellow"
}

func describeState(group Group) string {
	if group.Total == 0 {
		return "not created"
	}
	return fmt.Sprintf("%d/%d running", group.Running, group.Total)
}
