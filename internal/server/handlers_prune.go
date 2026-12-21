package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"docker-panel/internal/dockercli"
)

const engineRestartPhrase = "restart engine"

var prunePhrases = map[string]string{
	"containers": "prune containers",
	"images":     "prune images",
	"builder":    "prune build cache",
}

var removableStates = map[string]bool{"exited": true, "created": true, "dead": true}

type pruneRequest struct {
	Kind    string   `json:"kind"`
	IDs     []string `json:"ids"`
	Confirm string   `json:"confirm"`
}

type containerPreview struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Project    string `json:"project"`
	State      string `json:"state"`
	Status     string `json:"status"`
	InRegistry bool   `json:"inRegistry"`
}

type prunePreview struct {
	Kind       string                    `json:"kind"`
	Phrase     string                    `json:"phrase"`
	Containers []containerPreview        `json:"containers,omitempty"`
	Images     []dockercli.DanglingImage `json:"images,omitempty"`
	TotalSize  string                    `json:"totalSize,omitempty"`
}

// --- Validation ---

func checkConfirm(got, want string) error {
	if want == "" || got != want {
		return fmt.Errorf("confirmation text must be exactly %q", want)
	}
	return nil
}

func removableContainers(containers []dockercli.Container) []dockercli.Container {
	removable := []dockercli.Container{}
	for _, container := range containers {
		if removableStates[container.State] {
			removable = append(removable, container)
		}
	}
	return removable
}

func validateRemoveIDs(ids []string, containers []dockercli.Container) error {
	if len(ids) == 0 {
		return errors.New("select at least one container")
	}
	byID := map[string]dockercli.Container{}
	for _, container := range containers {
		byID[container.ID] = container
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if !dockercli.ValidName(id) {
			return fmt.Errorf("invalid container id %q", id)
		}
		if seen[id] {
			return fmt.Errorf("duplicate container id %q", id)
		}
		seen[id] = true
		container, ok := byID[id]
		if !ok {
			return fmt.Errorf("container %s is not in the removable set", id)
		}
		if !removableStates[container.State] {
			return fmt.Errorf("container %s is not stopped", container.Name)
		}
	}
	return nil
}

// --- Preview ---

func (s *Server) handlePrunePreview(w http.ResponseWriter, r *http.Request) {
	kind := r.URL.Query().Get("kind")
	phrase, ok := prunePhrases[kind]
	if !ok {
		writeError(w, http.StatusBadRequest, "unsupported prune target "+kind)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	preview := prunePreview{Kind: kind, Phrase: phrase}
	var err error
	switch kind {
	case "containers":
		preview.Containers, err = s.containerPreview(ctx)
	case "images":
		preview.Images, preview.TotalSize, err = s.imagePreview(ctx)
	case "builder":
		preview.TotalSize, err = s.builderPreview(ctx)
	}
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, preview)
}

func (s *Server) containerPreview(ctx context.Context) ([]containerPreview, error) {
	containers, err := s.Docker.ListContainers(ctx)
	if err != nil {
		return nil, err
	}
	registry, err := s.loadRegistry()
	if err != nil {
		return nil, err
	}
	registered := map[string]bool{}
	for _, project := range registry {
		registered[project.Name] = true
	}
	items := []containerPreview{}
	for _, container := range removableContainers(containers) {
		items = append(items, containerPreview{
			ID: container.ID, Name: container.Name, Project: container.Project,
			State: container.State, Status: container.Status,
			InRegistry: container.Project != "" && registered[container.Project],
		})
	}
	return items, nil
}

func (s *Server) imagePreview(ctx context.Context) ([]dockercli.DanglingImage, string, error) {
	images, err := s.Docker.DanglingImages(ctx)
	if err != nil {
		return nil, "", err
	}
	var total int64
	for _, image := range images {
		total += dockercli.ParseBytes(image.Size)
	}
	return images, formatSize(total), nil
}

func (s *Server) builderPreview(ctx context.Context) (string, error) {
	disk, err := s.cachedDisk(ctx, true)
	if err != nil {
		return "", err
	}
	for _, row := range disk {
		if row.Type == "Build Cache" {
			return row.Reclaimable, nil
		}
	}
	return "0B", nil
}

func formatSize(bytes int64) string {
	units := []string{"B", "KB", "MB", "GB", "TB"}
	value := float64(bytes)
	index := 0
	for value >= 1000 && index < len(units)-1 {
		value /= 1000
		index++
	}
	if index == 0 {
		return fmt.Sprintf("%dB", bytes)
	}
	return fmt.Sprintf("%.1f%s", value, units[index])
}

// --- Prune execution ---

func (s *Server) handlePrune(w http.ResponseWriter, r *http.Request) {
	var req pruneRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64*1024)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	phrase, ok := prunePhrases[req.Kind]
	if !ok {
		writeError(w, http.StatusBadRequest, "unsupported prune target "+req.Kind)
		return
	}
	if err := checkConfirm(req.Confirm, phrase); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Minute)
	defer cancel()
	output, err := s.runPrune(ctx, req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"output": output})
}

func (s *Server) runPrune(ctx context.Context, req pruneRequest) (string, error) {
	if req.Kind != "containers" {
		return s.Docker.Prune(ctx, req.Kind)
	}
	containers, err := s.Docker.ListContainers(ctx)
	if err != nil {
		return "", err
	}
	if err := validateRemoveIDs(req.IDs, containers); err != nil {
		return "", err
	}
	return s.Docker.RemoveContainers(ctx, req.IDs)
}
