package server

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"docker-panel/internal/dockercli"
)

const logTailLines = 200

func (s *Server) handleLogs(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !dockercli.ValidName(id) {
		writeError(w, http.StatusBadRequest, "invalid container id")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	text, err := s.Docker.LogsTail(ctx, id, logTailLines)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	io.WriteString(w, text)
}

// --- Follow over SSE ---

func (s *Server) handleLogStream(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "streaming unsupported")
		return
	}
	cmd, err := dockercli.LogsFollowCommand(r.Context(), r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	reader, writer := io.Pipe()
	cmd.Stdout = writer
	cmd.Stderr = writer
	if err := cmd.Start(); err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	go func() {
		cmd.Wait()
		writer.Close()
	}()

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	fmt.Fprint(w, ": connected\n\n")
	flusher.Flush()

	scanner := bufio.NewScanner(reader)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		encoded, _ := json.Marshal(scanner.Text())
		if _, err := fmt.Fprintf(w, "data: %s\n\n", encoded); err != nil {
			break
		}
		flusher.Flush()
	}
	reader.Close()
	fmt.Fprint(w, "event: end\ndata: {}\n\n")
	flusher.Flush()
}
