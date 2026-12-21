package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"time"

	"docker-panel/internal/dockercli"
	"docker-panel/internal/projects"
)

type projectActionRequest struct {
	Action  string `json:"action"`
	Extra   string `json:"extra"`
	Confirm string `json:"confirm"`
}

// --- Project actions ---

func resolveCommand(project projects.Project, req projectActionRequest) (string, []string, error) {
	if req.Extra != "" {
		argv, ok := project.Extra[req.Extra]
		if !ok {
			return "", nil, errors.New("unknown extra action " + req.Extra)
		}
		return project.Name + ": " + req.Extra, argv, nil
	}
	switch req.Action {
	case "up", "stop", "restart", "down":
		return project.Name + ": " + req.Action, project.Actions[req.Action], nil
	}
	return "", nil, errors.New("unknown action " + req.Action)
}

func (s *Server) handleProjectAction(w http.ResponseWriter, r *http.Request) {
	var req projectActionRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	registry, err := s.loadRegistry()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	project, ok := projects.Find(registry, r.PathValue("name"))
	if !ok {
		writeError(w, http.StatusNotFound, "project not in registry")
		return
	}
	if req.Extra == "" && req.Action == "down" {
		if err := checkConfirm(req.Confirm, project.Name); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	title, argv, err := resolveCommand(project, req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if info, statErr := os.Stat(project.Dir); statErr != nil || !info.IsDir() {
		writeError(w, http.StatusBadRequest, "project dir not found: "+project.Dir)
		return
	}
	job, err := s.Jobs.Start("project:"+project.Name, title, project.Dir, argv)
	if err != nil {
		writeJobError(w, err)
		return
	}
	writeJSON(w, http.StatusAccepted, job)
}

func (s *Server) handleJob(w http.ResponseWriter, r *http.Request) {
	job, ok := s.Jobs.Get(r.PathValue("id"))
	if !ok {
		writeError(w, http.StatusNotFound, "job not found")
		return
	}
	writeJSON(w, http.StatusOK, job)
}

func writeJobError(w http.ResponseWriter, err error) {
	if errors.Is(err, ErrJobRunning) {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	writeError(w, http.StatusInternalServerError, err.Error())
}

// --- Container actions ---

func (s *Server) handleContainerAction(w http.ResponseWriter, r *http.Request) {
	id, action := r.PathValue("id"), r.PathValue("action")
	if !dockercli.ValidName(id) {
		writeError(w, http.StatusBadRequest, "invalid container id")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()
	output, err := s.Docker.ContainerAction(ctx, action, id)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"output": output})
}
