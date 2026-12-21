#!/usr/bin/env bash
set -euo pipefail

# --- Usage ---
usage() {
  cat <<USAGE
Cap the total memory of all Docker containers (native Docker Engine, cgroup v2 + systemd).

  sudo bash docker-memlimit.sh [PERCENT] [--swap SIZE]   apply (default 70% of RAM, swap 2G)
  sudo bash docker-memlimit.sh --status                  show current limit and usage
  sudo bash docker-memlimit.sh --remove                  remove the limit

MemoryMax = PERCENT of RAM (hard cap, the kernel kills processes inside containers only).
MemoryHigh = 90% of MemoryMax (containers are throttled and reclaimed before the cap).
Running containers move into the limited slice when Docker restarts; no recreate needed.
USAGE
}

SLICE=docker-limit.slice
SLICE_FILE=/etc/systemd/system/$SLICE
DAEMON_JSON=/etc/docker/daemon.json
CGROUP_DIR=/sys/fs/cgroup/docker.slice/$SLICE

human() { awk -v b="$1" 'BEGIN{printf "%.1fG", b/1073741824}'; }

status() {
  if [ ! -d "$CGROUP_DIR" ]; then echo "no limit active"; return; fi
  echo "limit: high=$(human "$(cat $CGROUP_DIR/memory.high)") max=$(human "$(cat $CGROUP_DIR/memory.max)") swap.max=$(human "$(cat $CGROUP_DIR/memory.swap.max)")"
  echo "usage: $(human "$(cat $CGROUP_DIR/memory.current)")"
}

require_root() { [ "$(id -u)" -eq 0 ] || { echo "run with sudo"; exit 1; }; }

preflight() {
  command -v jq >/dev/null || { echo "jq is required (sudo apt install jq)"; exit 1; }
  [ "$(stat -fc %T /sys/fs/cgroup)" = "cgroup2fs" ] || { echo "cgroup v2 is required"; exit 1; }
  [ "$(docker info --format '{{.CgroupDriver}}' 2>/dev/null)" = "systemd" ] || { echo "docker must use the systemd cgroup driver"; exit 1; }
}

write_daemon_json() {
  local parent=$1
  mkdir -p "$(dirname "$DAEMON_JSON")"
  if [ -s "$DAEMON_JSON" ]; then
    cp "$DAEMON_JSON" "$DAEMON_JSON.bak.$(date +%s)"
    if [ -n "$parent" ]; then
      jq --arg p "$parent" '.["cgroup-parent"] = $p' "$DAEMON_JSON" > "$DAEMON_JSON.tmp"
    else
      jq 'del(.["cgroup-parent"])' "$DAEMON_JSON" > "$DAEMON_JSON.tmp"
    fi
    mv "$DAEMON_JSON.tmp" "$DAEMON_JSON"
  elif [ -n "$parent" ]; then
    printf '{\n  "cgroup-parent": "%s"\n}\n' "$parent" > "$DAEMON_JSON"
  fi
}

apply() {
  local pct=$1 swap=$2
  [[ "$pct" =~ ^[0-9]+$ ]] && [ "$pct" -ge 20 ] && [ "$pct" -le 90 ] || { echo "PERCENT must be 20-90"; exit 1; }
  local total_kb max high
  total_kb=$(awk '/^MemTotal/{print $2}' /proc/meminfo)
  max=$(( total_kb * 1024 * pct / 100 ))
  high=$(( max * 90 / 100 ))
  cat > "$SLICE_FILE" <<SLICEUNIT
[Unit]
Description=Memory cap for Docker containers

[Slice]
MemoryAccounting=yes
MemoryHigh=$high
MemoryMax=$max
MemorySwapMax=$swap
SLICEUNIT
  write_daemon_json "$SLICE"
  systemctl daemon-reload
  systemctl start "$SLICE"
  echo "restarting docker (running containers stop for a few seconds)"
  systemctl restart docker
  echo "RAM $(human $(( total_kb * 1024 ))) -> max $(human "$max") (${pct}%), high $(human "$high"), swap $swap"
  status
}

remove() {
  write_daemon_json ""
  systemctl stop "$SLICE" 2>/dev/null || true
  rm -f "$SLICE_FILE"
  systemctl daemon-reload
  systemctl restart docker
  echo "limit removed"
}

# --- Main ---
case "${1:-}" in
  -h|--help) usage ;;
  --status) status ;;
  --remove) require_root; remove ;;
  *)
    require_root; preflight
    pct=70; swap=2G
    while [ $# -gt 0 ]; do
      case "$1" in
        --swap) swap=$2; shift 2 ;;
        *) pct=$1; shift ;;
      esac
    done
    apply "$pct" "$swap"
    ;;
esac
