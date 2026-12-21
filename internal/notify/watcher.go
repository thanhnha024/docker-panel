package notify

import (
	"bufio"
	"context"
	"log"
	"os/exec"
	"time"

	"docker-panel/internal/dockercli"
)

const (
	minBackoff    = time.Second
	maxBackoff    = 30 * time.Second
	healthyUptime = 30 * time.Second
)

type Sender func(title, body string) error

func DesktopSender(title, body string) error {
	return exec.Command("notify-send", "-u", "critical", title, body).Run()
}

type Watcher struct {
	Rule   *Rule
	Store  *Store
	Send   Sender
	Now    func() time.Time
	Events func(ctx context.Context) *exec.Cmd
}

func NewWatcher(store *Store) *Watcher {
	return &Watcher{
		Rule:   NewRule(),
		Store:  store,
		Send:   DesktopSender,
		Now:    time.Now,
		Events: dockercli.EventsCommand,
	}
}

// --- Run loop ---

func (w *Watcher) Run(ctx context.Context) {
	backoff := minBackoff
	for ctx.Err() == nil {
		started := time.Now()
		if err := w.runOnce(ctx); err != nil && ctx.Err() == nil {
			log.Printf("docker events watcher: %v", err)
		}
		if time.Since(started) > healthyUptime {
			backoff = minBackoff
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(backoff):
		}
		backoff = min(backoff*2, maxBackoff)
	}
}

func (w *Watcher) runOnce(ctx context.Context) error {
	cmd := w.Events(ctx)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	scanner := bufio.NewScanner(stdout)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		w.Handle(scanner.Bytes())
	}
	waitErr := cmd.Wait()
	if err := scanner.Err(); err != nil {
		return err
	}
	return waitErr
}

func (w *Watcher) Handle(line []byte) {
	event, err := ParseEvent(line)
	if err != nil {
		log.Print(err)
		return
	}
	alert, raised := w.Rule.Evaluate(event, w.Now())
	if !raised {
		return
	}
	w.Store.Add(alert)
	if err := w.Send("Docker Panel", alert.Message); err != nil {
		log.Printf("notify-send: %v", err)
	}
}
