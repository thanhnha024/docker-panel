package dockercli

import (
	"context"
	"slices"
	"testing"
)

func TestDockerArgsTargetDefaultContext(t *testing.T) {
	args := DockerArgs("ps")
	if len(args) < 3 || args[0] != "--context" || args[1] != "default" || args[2] != "ps" {
		t.Errorf("args: %v", args)
	}
}

func TestCommandCarriesContext(t *testing.T) {
	cmd := Command(context.Background(), "ps")
	if !slices.Contains(cmd.Env, "DOCKER_CONTEXT=default") {
		t.Error("DOCKER_CONTEXT=default missing from env")
	}
	if !slices.Contains(cmd.Args, "--context") {
		t.Errorf("args: %v", cmd.Args)
	}
}
