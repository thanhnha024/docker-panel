package dockercli

type Port struct {
	HostPort      int    `json:"hostPort"`
	ContainerPort int    `json:"containerPort"`
	Proto         string `json:"proto"`
	URL           string `json:"url,omitempty"`
}

type Container struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Image      string  `json:"image"`
	State      string  `json:"state"`
	Status     string  `json:"status"`
	Health     string  `json:"health"`
	ExitCode   int     `json:"exitCode"`
	Project    string  `json:"project"`
	Ports      []Port  `json:"ports"`
	CPUPercent float64 `json:"cpuPercent"`
	MemBytes   int64   `json:"memBytes"`
	MemUsage   string  `json:"memUsage"`
	Color      string  `json:"color"`
}

type Stat struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	CPUPercent float64 `json:"cpuPercent"`
	MemPercent float64 `json:"memPercent"`
	MemBytes   int64   `json:"memBytes"`
	MemUsage   string  `json:"memUsage"`
}

type DiskUsage struct {
	Type        string `json:"type"`
	Total       string `json:"total"`
	Active      string `json:"active"`
	Size        string `json:"size"`
	Reclaimable string `json:"reclaimable"`
}

type EngineStatus struct {
	Service string `json:"service"`
	Version string `json:"version"`
	Error   string `json:"error,omitempty"`
}
