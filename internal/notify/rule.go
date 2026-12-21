package notify

import (
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"time"
)

const (
	stopWindow    = 20 * time.Second
	dedupeWindow  = 5 * time.Minute
	pruneAboveLen = 2000
)

type Event struct {
	Action string `json:"Action"`
	Actor  struct {
		ID         string            `json:"ID"`
		Attributes map[string]string `json:"Attributes"`
	} `json:"Actor"`
}

type Alert struct {
	Time      time.Time `json:"time"`
	Container string    `json:"container"`
	Reason    string    `json:"reason"`
	Message   string    `json:"message"`
}

func ParseEvent(line []byte) (Event, error) {
	var event Event
	if err := json.Unmarshal(line, &event); err != nil {
		return event, fmt.Errorf("parse docker event: %w", err)
	}
	return event, nil
}

func (e Event) ContainerName() string {
	if name := e.Actor.Attributes["name"]; name != "" {
		return name
	}
	return e.Actor.ID
}

// IsComposeService reports whether the container is a long-running compose
// service. The compose project/service labels are inherited from the image, so
// they also appear on one-off `docker run` containers; only real service
// containers carry com.docker.compose.oneoff=False.
func (e Event) IsComposeService() bool {
	return e.Actor.Attributes["com.docker.compose.oneoff"] == "False"
}

// --- Rule ---

type Rule struct {
	mu        sync.Mutex
	lastStop  map[string]time.Time
	lastAlert map[string]time.Time
}

func NewRule() *Rule {
	return &Rule{lastStop: map[string]time.Time{}, lastAlert: map[string]time.Time{}}
}

func (r *Rule) Evaluate(event Event, now time.Time) (Alert, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.pruneLocked(now)

	name := event.ContainerName()
	action := event.Action

	switch {
	case action == "stop" || action == "kill":
		r.lastStop[name] = now
		return Alert{}, false
	case action == "die":
		if !event.IsComposeService() {
			return Alert{}, false
		}
		return r.evaluateDie(event, name, now)
	case strings.HasPrefix(action, "health_status"):
		state := strings.TrimSpace(strings.TrimPrefix(strings.TrimPrefix(action, "health_status"), ":"))
		if state != "unhealthy" || !event.IsComposeService() {
			return Alert{}, false
		}
		return r.raise(name, "unhealthy", fmt.Sprintf("%s is unhealthy", name), now)
	}
	return Alert{}, false
}

func (r *Rule) evaluateDie(event Event, name string, now time.Time) (Alert, bool) {
	exitCode := event.Actor.Attributes["exitCode"]
	if exitCode == "" || exitCode == "0" {
		return Alert{}, false
	}
	if stoppedAt, ok := r.lastStop[name]; ok && now.Sub(stoppedAt) <= stopWindow {
		return Alert{}, false
	}
	return r.raise(name, "died", fmt.Sprintf("%s died (exit code %s)", name, exitCode), now)
}

func (r *Rule) raise(name, reason, message string, now time.Time) (Alert, bool) {
	key := name + "|" + reason
	if sent, ok := r.lastAlert[key]; ok && now.Sub(sent) < dedupeWindow {
		return Alert{}, false
	}
	r.lastAlert[key] = now
	return Alert{Time: now, Container: name, Reason: reason, Message: message}, true
}

func (r *Rule) pruneLocked(now time.Time) {
	if len(r.lastStop)+len(r.lastAlert) < pruneAboveLen {
		return
	}
	for key, at := range r.lastStop {
		if now.Sub(at) > stopWindow {
			delete(r.lastStop, key)
		}
	}
	for key, at := range r.lastAlert {
		if now.Sub(at) > dedupeWindow {
			delete(r.lastAlert, key)
		}
	}
}
