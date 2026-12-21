package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"docker-panel/internal/dockercli"
	"docker-panel/internal/notify"
	"docker-panel/internal/projects"
	"docker-panel/internal/server"
	"docker-panel/web"
)

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func main() {
	defaultRegistry, err := projects.DefaultPath()
	if err != nil {
		log.Fatal(err)
	}
	addr := flag.String("addr", envOr("DOCKER_PANEL_ADDR", "127.0.0.1:7575"), "listen address")
	registryPath := flag.String("projects", envOr("DOCKER_PANEL_PROJECTS", defaultRegistry), "project registry file")
	flag.Parse()

	host, port, err := net.SplitHostPort(*addr)
	if err != nil {
		log.Fatalf("invalid addr: %v", err)
	}
	if host != "127.0.0.1" && host != "localhost" {
		log.Fatalf("refusing to listen on %q: loopback only", host)
	}
	if err := projects.EnsureFile(*registryPath); err != nil {
		log.Fatalf("registry: %v", err)
	}
	token, err := server.NewToken()
	if err != nil {
		log.Fatal(err)
	}

	alerts := notify.NewStore()
	srv := &server.Server{
		Docker:       dockercli.NewClient(),
		Jobs:         server.NewJobManager(),
		Alerts:       alerts,
		RegistryPath: *registryPath,
		Token:        token,
		Port:         port,
		Assets:       web.Files,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go notify.NewWatcher(alerts).Run(ctx)

	httpServer := &http.Server{Addr: *addr, Handler: srv.Handler(), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		httpServer.Shutdown(shutdownCtx)
	}()
	log.Printf("docker-panel listening on http://%s", *addr)
	if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
