package server

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"docker-panel/internal/dockercli"
	"docker-panel/internal/projects"
)

type Totals struct {
	Running  int     `json:"running"`
	Total    int     `json:"total"`
	CPU      float64 `json:"cpu"`
	MemBytes int64   `json:"memBytes"`
}

type Overview struct {
	GeneratedAt time.Time        `json:"generatedAt"`
	Groups      []projects.Group `json:"groups"`
	Totals      Totals           `json:"totals"`
	StatsError  string           `json:"statsError,omitempty"`
}

func (s *Server) handleOverview(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()

	registry, err := s.loadRegistry()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	containers, err := s.Docker.ListContainers(ctx)
	if err != nil {
		writeError(w, http.StatusBadGateway, "docker ps: "+err.Error())
		return
	}

	overview := Overview{GeneratedAt: time.Now()}
	var stats []dockercli.Stat
	if r.URL.Query().Get("stats") == "1" {
		var statsErr error
		stats, statsErr = s.cachedStats(ctx)
		if statsErr != nil {
			overview.StatsError = statsErr.Error()
		}
	} else {
		stats, _ = s.stats.Peek()
	}
	overview.Totals = mergeStats(containers, stats)
	overview.Groups = projects.Build(containers, registry)
	writeJSON(w, http.StatusOK, overview)
}

func mergeStats(containers []dockercli.Container, stats []dockercli.Stat) Totals {
	totals := Totals{Total: len(containers)}
	for i := range containers {
		if containers[i].State != "running" {
			continue
		}
		totals.Running++
		stat, ok := matchStat(stats, containers[i].ID)
		if !ok {
			continue
		}
		containers[i].CPUPercent = stat.CPUPercent
		containers[i].MemBytes = stat.MemBytes
		containers[i].MemUsage = stat.MemUsage
		totals.CPU += stat.CPUPercent
		totals.MemBytes += stat.MemBytes
	}
	return totals
}

func matchStat(stats []dockercli.Stat, id string) (dockercli.Stat, bool) {
	for _, stat := range stats {
		if strings.HasPrefix(stat.ID, id) || strings.HasPrefix(id, stat.ID) {
			return stat, true
		}
	}
	return dockercli.Stat{}, false
}

// --- Engine ---

func (s *Server) handleEngine(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	writeJSON(w, http.StatusOK, s.Docker.Engine(ctx))
}

func (s *Server) handleEngineRestart(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Confirm string `json:"confirm"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if err := checkConfirm(req.Confirm, engineRestartPhrase); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	job, err := s.Jobs.Start("engine", "Restart Docker engine", "/", []string{"pkexec", "systemctl", "restart", "docker"})
	if err != nil {
		writeJobError(w, err)
		return
	}
	writeJSON(w, http.StatusAccepted, job)
}

// --- Resources ---

func (s *Server) handleResources(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()

	response := map[string]any{"stats": []dockercli.Stat{}, "disk": []dockercli.DiskUsage{}}
	stats, err := s.cachedStats(ctx)
	if err != nil {
		response["statsError"] = err.Error()
	} else {
		response["stats"] = stats
	}
	disk, err := s.cachedDisk(ctx, r.URL.Query().Get("refresh") == "1")
	if err != nil {
		response["diskError"] = err.Error()
	} else {
		response["disk"] = disk
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *Server) handleAlerts(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"alerts": s.Alerts.List()})
}

func (s *Server) handleAlertsClear(w http.ResponseWriter, r *http.Request) {
	s.Alerts.Clear()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
