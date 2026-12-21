package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"docker-panel/internal/notify"
)

const testToken = "tok123"

func newTestServer() http.Handler {
	srv := &Server{
		Jobs:   NewJobManager(),
		Alerts: notify.NewStore(),
		Token:  testToken,
		Port:   "7575",
		Assets: fstest.MapFS{"index.html": {Data: []byte(`<meta content="__PANEL_TOKEN__">`)}},
	}
	return srv.Handler()
}

func do(handler http.Handler, method, path, host string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader("{}"))
	req.Host = host
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestHostGuard(t *testing.T) {
	handler := newTestServer()
	for _, host := range []string{"127.0.0.1:7575", "localhost:7575"} {
		if rec := do(handler, "GET", "/", host, nil); rec.Code != 200 {
			t.Errorf("%s: got %d", host, rec.Code)
		}
	}
	for _, host := range []string{"evil.com", "evil.com:7575", "127.0.0.1:9999", "127.0.0.1"} {
		if rec := do(handler, "GET", "/", host, nil); rec.Code != 403 {
			t.Errorf("%s: got %d want 403", host, rec.Code)
		}
	}
}

func TestIndexInjectsToken(t *testing.T) {
	rec := do(newTestServer(), "GET", "/", "127.0.0.1:7575", nil)
	if !strings.Contains(rec.Body.String(), testToken) || strings.Contains(rec.Body.String(), tokenPlaceholder) {
		t.Errorf("body: %s", rec.Body.String())
	}
}

func TestTokenRequiredOnPost(t *testing.T) {
	handler := newTestServer()
	if rec := do(handler, "POST", "/api/containers/web/start", "127.0.0.1:7575", nil); rec.Code != 403 {
		t.Errorf("no token: got %d", rec.Code)
	}
	if rec := do(handler, "POST", "/api/containers/web/start", "127.0.0.1:7575", map[string]string{tokenHeader: "wrong"}); rec.Code != 403 {
		t.Errorf("wrong token: got %d", rec.Code)
	}
	rec := do(handler, "POST", "/api/containers/-rf/start", "127.0.0.1:7575", map[string]string{tokenHeader: testToken})
	if rec.Code != 400 {
		t.Errorf("invalid id with token: got %d want 400", rec.Code)
	}
}

func TestForeignOriginRejected(t *testing.T) {
	rec := do(newTestServer(), "GET", "/", "127.0.0.1:7575", map[string]string{"Origin": "http://evil.com"})
	if rec.Code != 403 {
		t.Errorf("got %d", rec.Code)
	}
}

func TestNoCORSHeaders(t *testing.T) {
	rec := do(newTestServer(), "GET", "/", "127.0.0.1:7575", nil)
	if rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Error("CORS header must not be set")
	}
}

func TestUnknownContainerActionRejected(t *testing.T) {
	rec := do(newTestServer(), "POST", "/api/containers/web/rm", "127.0.0.1:7575", map[string]string{tokenHeader: testToken})
	if rec.Code != 400 {
		t.Errorf("got %d want 400", rec.Code)
	}
}

func TestUnknownPruneTargetRejected(t *testing.T) {
	rec := do(newTestServer(), "POST", "/api/prune/volumes", "127.0.0.1:7575", map[string]string{tokenHeader: testToken})
	if rec.Code != 400 {
		t.Errorf("got %d want 400", rec.Code)
	}
}

// --- Jobs ---

func waitJob(t *testing.T, manager *JobManager, id string) JobView {
	t.Helper()
	for i := 0; i < 100; i++ {
		view, _ := manager.Get(id)
		if view.Status != "running" {
			return view
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("job did not finish")
	return JobView{}
}

func TestJobSuccessAndOutput(t *testing.T) {
	manager := NewJobManager()
	started, err := manager.Start("k", "echo", t.TempDir(), []string{"sh", "-c", "echo hello; echo oops >&2"})
	if err != nil {
		t.Fatal(err)
	}
	view := waitJob(t, manager, started.ID)
	if view.Status != "success" || view.ExitCode != 0 || len(view.Output) != 2 {
		t.Errorf("view: %+v", view)
	}
}

func TestJobFailureExitCode(t *testing.T) {
	manager := NewJobManager()
	started, _ := manager.Start("k", "fail", t.TempDir(), []string{"sh", "-c", "exit 3"})
	view := waitJob(t, manager, started.ID)
	if view.Status != "failed" || view.ExitCode != 3 {
		t.Errorf("view: %+v", view)
	}
}

func TestJobKeepsLast200Lines(t *testing.T) {
	manager := NewJobManager()
	started, _ := manager.Start("k", "many", t.TempDir(), []string{"sh", "-c", "seq 1 500"})
	view := waitJob(t, manager, started.ID)
	if len(view.Output) != 200 || view.Output[199] != "500" {
		t.Errorf("len=%d last=%q", len(view.Output), view.Output[len(view.Output)-1])
	}
}

func TestJobRejectsConcurrentSameKey(t *testing.T) {
	manager := NewJobManager()
	first, _ := manager.Start("k", "slow", t.TempDir(), []string{"sleep", "1"})
	if _, err := manager.Start("k", "again", t.TempDir(), []string{"true"}); err != ErrJobRunning {
		t.Errorf("got %v", err)
	}
	waitJob(t, manager, first.ID)
}

func TestJobMissingBinaryFails(t *testing.T) {
	manager := NewJobManager()
	started, _ := manager.Start("k", "missing", t.TempDir(), []string{"definitely-not-a-binary"})
	view := waitJob(t, manager, started.ID)
	if view.Status != "failed" {
		t.Errorf("view: %+v", view)
	}
}
