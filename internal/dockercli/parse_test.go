package dockercli

import "testing"

const psFixture = `{"ID":"aaa111","Names":"web-app","Image":"nginx:1","State":"running","Status":"Up 2 hours (healthy)","Ports":"0.0.0.0:8000->80/tcp, [::]:8000->80/tcp, 9000/tcp","Labels":"com.docker.compose.project=demo,com.docker.compose.project.config_files=/a/b,c.yml"}
{"ID":"bbb222","Names":"web-db","Image":"postgres:15","State":"exited","Status":"Exited (1) 3 minutes ago","Ports":"","Labels":"com.docker.compose.project=demo"}
{"ID":"ccc333","Names":"tunnel","Image":"cf:latest","State":"running","Status":"Up 5 seconds (health: starting)","Ports":"0.0.0.0:5353->53/udp","Labels":""}
`

func TestParseContainers(t *testing.T) {
	containers, err := ParseContainers([]byte(psFixture))
	if err != nil {
		t.Fatal(err)
	}
	if len(containers) != 3 {
		t.Fatalf("got %d containers", len(containers))
	}
	web := containers[0]
	if web.Project != "demo" || web.Health != "healthy" || web.Color != "green" {
		t.Errorf("web: %+v", web)
	}
	if len(web.Ports) != 1 || web.Ports[0].URL != "http://localhost:8000" {
		t.Errorf("web ports: %+v", web.Ports)
	}
	if db := containers[1]; db.ExitCode != 1 || db.Color != "red" {
		t.Errorf("db: %+v", db)
	}
	tunnel := containers[2]
	if tunnel.Project != "" || tunnel.Health != "starting" || tunnel.Color != "yellow" {
		t.Errorf("tunnel: %+v", tunnel)
	}
	if len(tunnel.Ports) != 1 || tunnel.Ports[0].URL != "" {
		t.Errorf("udp port must have no link: %+v", tunnel.Ports)
	}
}

func TestParseContainersRejectsBadJSON(t *testing.T) {
	if _, err := ParseContainers([]byte("{nope")); err == nil {
		t.Fatal("expected error")
	}
}

func TestContainerColorExitZeroIsGrey(t *testing.T) {
	if got := ContainerColor(Container{State: "exited", ExitCode: 0}); got != "grey" {
		t.Errorf("got %s", got)
	}
	if got := ContainerColor(Container{State: "running", Health: "unhealthy"}); got != "red" {
		t.Errorf("got %s", got)
	}
}

const statsFixture = `{"ID":"aaa111","Name":"web-app","CPUPerc":"1.50%","MemPerc":"0.20%","MemUsage":"12.5MiB / 7.5GiB"}
{"ID":"bbb222","Name":"web-db","CPUPerc":"--","MemPerc":"--","MemUsage":"0B / 0B"}
`

func TestParseStats(t *testing.T) {
	stats, err := ParseStats([]byte(statsFixture))
	if err != nil {
		t.Fatal(err)
	}
	if stats[0].CPUPercent != 1.5 || stats[0].MemBytes != 13107200 {
		t.Errorf("stats[0]: %+v", stats[0])
	}
	if stats[1].CPUPercent != 0 || stats[1].MemBytes != 0 {
		t.Errorf("stats[1]: %+v", stats[1])
	}
}

func TestParseDiskUsage(t *testing.T) {
	fixture := `{"Type":"Images","TotalCount":"21","Active":"5","Size":"8.1GB","Reclaimable":"3.2GB (39%)"}
{"Type":"Build Cache","TotalCount":"0","Active":"0","Size":"0B","Reclaimable":"0B"}
`
	usage, err := ParseDiskUsage([]byte(fixture))
	if err != nil {
		t.Fatal(err)
	}
	if len(usage) != 2 || usage[0].Type != "Images" || usage[0].Reclaimable != "3.2GB (39%)" {
		t.Errorf("usage: %+v", usage)
	}
}

func TestParseBytes(t *testing.T) {
	cases := map[string]int64{"1KiB": 1024, "2MB": 2000000, "0B": 0, "1.5GiB": 1610612736, "junk": 0}
	for input, want := range cases {
		if got := ParseBytes(input); got != want {
			t.Errorf("ParseBytes(%q)=%d want %d", input, got, want)
		}
	}
}

func TestValidName(t *testing.T) {
	valid := []string{"web-app", "a1b2c3", "my_app.1", "0abc"}
	invalid := []string{"", "-rf", ".hidden", "a b", "a;b", "$(x)", "a/b", "../x", "a\nb"}
	for _, name := range valid {
		if !ValidName(name) {
			t.Errorf("%q should be valid", name)
		}
	}
	for _, name := range invalid {
		if ValidName(name) {
			t.Errorf("%q should be invalid", name)
		}
	}
}
