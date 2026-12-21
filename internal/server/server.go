package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io/fs"
	"net/http"
	"time"

	"docker-panel/internal/dockercli"
	"docker-panel/internal/notify"
	"docker-panel/internal/projects"
)

const tokenPlaceholder = "__PANEL_TOKEN__"

type Server struct {
	Docker       *dockercli.Client
	Jobs         *JobManager
	Alerts       *notify.Store
	RegistryPath string
	Token        string
	Port         string
	Assets       fs.FS

	stats ttlCache[[]dockercli.Stat]
	disk  ttlCache[[]dockercli.DiskUsage]
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	// --- Pages ---
	mux.HandleFunc("GET /{$}", s.handleIndex)
	mux.Handle("GET /style.css", http.FileServerFS(s.Assets))
	mux.Handle("GET /favicon.svg", http.FileServerFS(s.Assets))
	mux.Handle("GET /js/", http.FileServerFS(s.Assets))

	// --- Overview and engine ---
	mux.HandleFunc("GET /api/overview", s.handleOverview)
	mux.HandleFunc("GET /api/engine", s.handleEngine)
	mux.HandleFunc("POST /api/engine/restart", s.handleEngineRestart)

	// --- Projects and jobs ---
	mux.HandleFunc("POST /api/projects/{name}/actions", s.handleProjectAction)
	mux.HandleFunc("GET /api/jobs/{id}", s.handleJob)

	// --- Containers and logs ---
	mux.HandleFunc("POST /api/containers/{id}/{action}", s.handleContainerAction)
	mux.HandleFunc("GET /api/containers/{id}/logs", s.handleLogs)
	mux.HandleFunc("GET /api/containers/{id}/logs/stream", s.handleLogStream)

	// --- Resources ---
	mux.HandleFunc("GET /api/resources", s.handleResources)
	mux.HandleFunc("GET /api/prune/preview", s.handlePrunePreview)
	mux.HandleFunc("POST /api/prune", s.handlePrune)

	// --- Alerts ---
	mux.HandleFunc("GET /api/alerts", s.handleAlerts)
	mux.HandleFunc("POST /api/alerts/clear", s.handleAlertsClear)

	return Guard(s.Port, s.Token, mux)
}

func (s *Server) handleIndex(w http.ResponseWriter, r *http.Request) {
	page, err := fs.ReadFile(s.Assets, "index.html")
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	page = bytes.ReplaceAll(page, []byte(tokenPlaceholder), []byte(s.Token))
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(page)
}

// --- Cached docker queries ---

func (s *Server) cachedStats(ctx context.Context) ([]dockercli.Stat, error) {
	return s.stats.Get(statsTTL, false, func() ([]dockercli.Stat, error) {
		fetchCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
		defer cancel()
		return s.Docker.Stats(fetchCtx)
	})
}

func (s *Server) cachedDisk(ctx context.Context, force bool) ([]dockercli.DiskUsage, error) {
	return s.disk.Get(diskTTL, force, func() ([]dockercli.DiskUsage, error) {
		fetchCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		return s.Docker.DiskUsage(fetchCtx)
	})
}

func (s *Server) loadRegistry() ([]projects.Project, error) {
	return projects.Load(s.RegistryPath)
}

// --- Response helpers ---

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}
