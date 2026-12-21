# docker-panel

Small local web UI to monitor and control the native Docker Engine. Go standard library only, no build step for the frontend.

- Listens on `127.0.0.1:7575` (override with `-addr` or `DOCKER_PANEL_ADDR`, loopback only).
- Talks to Docker through the `docker` CLI on context `default`.
- Project registry: `~/.config/docker-panel/projects.json` (created from `internal/projects/projects.example.json` on first run).
- Desktop alerts via `notify-send` for crashes and unhealthy compose service containers (one-off `docker run` containers are ignored); the Alerts page has a Clear button.

## Commands

```
make build      # bin/docker-panel
make test       # go vet + go test
make install    # ~/.local/bin, systemd user unit, .desktop entry
make uninstall
```

`make install` copies a gitignored `projects.local.json` to the config dir if the config file does not exist yet.

## Registry format

```json
[{"name": "my-app", "dir": "/home/you/projects/my-app",
  "actions": {"up": ["docker","compose","up","-d"], "stop": [...], "restart": [...], "down": [...]},
  "extra": {"Label": ["make", "target"]}}]
```

`name` must equal the compose project name.

## Cap Docker memory

`scripts/docker-memlimit.sh` puts every container into a systemd slice with a hard memory cap, so a runaway stack cannot freeze the machine.

```bash
sudo bash scripts/docker-memlimit.sh            # 70% of RAM, 2G swap
sudo bash scripts/docker-memlimit.sh 60 --swap 1G
bash scripts/docker-memlimit.sh --status
sudo bash scripts/docker-memlimit.sh --remove
```

Requires native Docker Engine with cgroup v2 and the systemd cgroup driver (Ubuntu 22.04+ default). Docker restarts once; running containers come back inside the limit.
