package notify

import (
	"testing"
	"time"
)

func event(action, name, exitCode string) Event {
	var e Event
	e.Action = action
	e.Actor.Attributes = map[string]string{"name": name, "com.docker.compose.oneoff": "False"}
	if exitCode != "" {
		e.Actor.Attributes["exitCode"] = exitCode
	}
	return e
}

var base = time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)

func TestDieNonZeroAlerts(t *testing.T) {
	rule := NewRule()
	alert, ok := rule.Evaluate(event("die", "web", "137"), base)
	if !ok || alert.Reason != "died" || alert.Container != "web" {
		t.Fatalf("got %+v %v", alert, ok)
	}
}

func TestDieZeroIgnored(t *testing.T) {
	if _, ok := NewRule().Evaluate(event("die", "job", "0"), base); ok {
		t.Fatal("exit 0 must not alert")
	}
}

func TestStopThenDieSuppressed(t *testing.T) {
	rule := NewRule()
	rule.Evaluate(event("kill", "web", ""), base)
	if _, ok := rule.Evaluate(event("die", "web", "137"), base.Add(2*time.Second)); ok {
		t.Fatal("die right after kill must be suppressed")
	}
}

func TestDieAfterStopWindowAlerts(t *testing.T) {
	rule := NewRule()
	rule.Evaluate(event("stop", "web", ""), base)
	if _, ok := rule.Evaluate(event("die", "web", "1"), base.Add(21*time.Second)); !ok {
		t.Fatal("die after window must alert")
	}
}

func TestStopOfOtherContainerDoesNotSuppress(t *testing.T) {
	rule := NewRule()
	rule.Evaluate(event("stop", "other", ""), base)
	if _, ok := rule.Evaluate(event("die", "web", "1"), base.Add(time.Second)); !ok {
		t.Fatal("must alert")
	}
}

func TestDedupeWindow(t *testing.T) {
	rule := NewRule()
	if _, ok := rule.Evaluate(event("die", "web", "1"), base); !ok {
		t.Fatal("first must alert")
	}
	if _, ok := rule.Evaluate(event("die", "web", "1"), base.Add(4*time.Minute)); ok {
		t.Fatal("duplicate inside 5 minutes must be dropped")
	}
	if _, ok := rule.Evaluate(event("die", "web", "1"), base.Add(5*time.Minute+time.Second)); !ok {
		t.Fatal("alert after window expected")
	}
}

func TestDedupeIsPerReason(t *testing.T) {
	rule := NewRule()
	rule.Evaluate(event("die", "web", "1"), base)
	if _, ok := rule.Evaluate(event("health_status: unhealthy", "web", ""), base.Add(time.Second)); !ok {
		t.Fatal("different reason must alert")
	}
}

func TestHealthStatus(t *testing.T) {
	rule := NewRule()
	if _, ok := rule.Evaluate(event("health_status: healthy", "web", ""), base); ok {
		t.Fatal("healthy must not alert")
	}
	if alert, ok := rule.Evaluate(event("health_status: unhealthy", "web", ""), base); !ok || alert.Reason != "unhealthy" {
		t.Fatalf("got %+v %v", alert, ok)
	}
}

func TestParseEvent(t *testing.T) {
	line := `{"Type":"container","Action":"die","Actor":{"ID":"abc","Attributes":{"name":"web","exitCode":"2"}}}`
	parsed, err := ParseEvent([]byte(line))
	if err != nil || parsed.ContainerName() != "web" || parsed.Actor.Attributes["exitCode"] != "2" {
		t.Fatalf("got %+v %v", parsed, err)
	}
}

func TestStoreKeepsLast50NewestFirst(t *testing.T) {
	store := NewStore()
	for i := 0; i < 60; i++ {
		store.Add(Alert{Container: "c", Message: string(rune('A' + i%26)), Time: base.Add(time.Duration(i) * time.Second)})
	}
	list := store.List()
	if len(list) != 50 || !list[0].Time.After(list[49].Time) {
		t.Fatalf("len=%d", len(list))
	}
}

func TestOnlyComposeServicesAlert(t *testing.T) {
	cases := []struct {
		name   string
		action string
		oneoff *string
		want   bool
	}{
		{"die missing label", "die", nil, false},
		{"die oneoff True", "die", ptr("True"), false},
		{"die oneoff False", "die", ptr("False"), true},
		{"unhealthy missing label", "health_status: unhealthy", nil, false},
		{"unhealthy oneoff True", "health_status: unhealthy", ptr("True"), false},
		{"unhealthy oneoff False", "health_status: unhealthy", ptr("False"), true},
	}
	for _, c := range cases {
		e := event(c.action, "web", "1")
		delete(e.Actor.Attributes, "com.docker.compose.oneoff")
		if c.oneoff != nil {
			e.Actor.Attributes["com.docker.compose.oneoff"] = *c.oneoff
		}
		if _, ok := NewRule().Evaluate(e, base); ok != c.want {
			t.Errorf("%s: got %v, want %v", c.name, ok, c.want)
		}
	}
}

func ptr(s string) *string { return &s }

func TestStoreClear(t *testing.T) {
	store := NewStore()
	store.Add(Alert{Container: "c"})
	store.Clear()
	if len(store.List()) != 0 {
		t.Fatal("store not cleared")
	}
}
