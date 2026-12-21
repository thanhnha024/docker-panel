package projects

import (
	"testing"

	"docker-panel/internal/dockercli"
)

func container(name, project, color, state string) dockercli.Container {
	return dockercli.Container{ID: name, Name: name, Project: project, Color: color, State: state}
}

func registryOf(names ...string) []Project {
	list := []Project{}
	for _, name := range names {
		list = append(list, Project{Name: name, Dir: "/tmp/" + name})
	}
	return list
}

func TestBuildGroupsAndMergesRegistry(t *testing.T) {
	containers := []dockercli.Container{
		container("web", "alpha", "green", "running"),
		container("db", "alpha", "green", "running"),
		container("tunnel", "", "green", "running"),
		container("old", "legacy", "grey", "exited"),
	}
	groups := Build(containers, registryOf("alpha", "beta"))
	names := []string{}
	for _, group := range groups {
		names = append(names, group.Name)
	}
	want := []string{"alpha", "beta", "legacy", "Standalone"}
	for i := range want {
		if names[i] != want[i] {
			t.Fatalf("order %v want %v", names, want)
		}
	}
	if groups[0].Color != "green" || groups[0].Running != 2 || !groups[0].Registered {
		t.Errorf("alpha: %+v", groups[0])
	}
	if groups[1].State != "not created" || groups[1].Color != "grey" || len(groups[1].Containers) != 0 {
		t.Errorf("beta: %+v", groups[1])
	}
	if groups[2].Registered || !groups[3].Standalone {
		t.Errorf("flags wrong: %+v %+v", groups[2], groups[3])
	}
}

func TestAggregateColor(t *testing.T) {
	cases := []struct {
		name  string
		input []string
		want  string
	}{
		{"empty", nil, "grey"},
		{"all green", []string{"green", "green"}, "green"},
		{"all grey", []string{"grey", "grey"}, "grey"},
		{"partial", []string{"green", "grey"}, "yellow"},
		{"starting", []string{"green", "yellow"}, "yellow"},
		{"red wins", []string{"green", "red", "grey"}, "red"},
	}
	for _, tc := range cases {
		containers := []dockercli.Container{}
		for _, color := range tc.input {
			containers = append(containers, dockercli.Container{Color: color})
		}
		if got := AggregateColor(containers); got != tc.want {
			t.Errorf("%s: got %s want %s", tc.name, got, tc.want)
		}
	}
}

func TestParseRegistryValidation(t *testing.T) {
	if _, err := Parse([]byte(`[{"name":"x","dir":"/tmp","actions":{"up":["a"]}}]`)); err == nil {
		t.Error("missing actions should fail")
	}
	if _, err := Parse(defaultRegistry); err != nil {
		t.Errorf("embedded example must be valid: %v", err)
	}
}

func TestRegistryColorValidation(t *testing.T) {
	data := []byte(`[
		{"name":"a","color":"teal","dir":"/x","actions":{"up":["u"],"stop":["s"],"restart":["r"],"down":["d"]}},
		{"name":"b","color":"chartreuse","dir":"/x","actions":{"up":["u"],"stop":["s"],"restart":["r"],"down":["d"]}}
	]`)
	list, err := Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	if list[0].Color != "teal" || list[1].Color != "" {
		t.Errorf("colors: %q %q", list[0].Color, list[1].Color)
	}
	groups := Build(nil, list)
	if groups[0].AppColor != "teal" || groups[1].AppColor != "" {
		t.Errorf("group colors: %q %q", groups[0].AppColor, groups[1].AppColor)
	}
}
