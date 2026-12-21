package server

import (
	"bufio"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"

	"docker-panel/internal/dockercli"
)

const (
	maxOutputLines = 200
	maxKeptJobs    = 100
)

var ErrJobRunning = errors.New("a job for this target is already running")

type JobView struct {
	ID         string     `json:"id"`
	Title      string     `json:"title"`
	Command    string     `json:"command"`
	Status     string     `json:"status"`
	ExitCode   int        `json:"exitCode"`
	Output     []string   `json:"output"`
	StartedAt  time.Time  `json:"startedAt"`
	FinishedAt *time.Time `json:"finishedAt,omitempty"`
}

type job struct {
	mu   sync.Mutex
	key  string
	view JobView
}

type JobManager struct {
	mu    sync.Mutex
	jobs  map[string]*job
	order []string
}

func NewJobManager() *JobManager {
	return &JobManager{jobs: map[string]*job{}}
}

// --- Start ---

func (m *JobManager) Start(key, title, dir string, argv []string) (JobView, error) {
	if len(argv) == 0 {
		return JobView{}, errors.New("empty command")
	}
	created, err := m.register(key, title, argv)
	if err != nil {
		return JobView{}, err
	}

	cmd := exec.Command(argv[0], argv[1:]...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), dockercli.ContextEnv)
	reader, writer := io.Pipe()
	cmd.Stdout = writer
	cmd.Stderr = writer
	if err := cmd.Start(); err != nil {
		created.finish(-1, err.Error())
		return created.snapshot(), nil
	}
	go created.collect(reader)
	go func() {
		err := cmd.Wait()
		writer.Close()
		code := cmd.ProcessState.ExitCode()
		extra := ""
		if err != nil && code == -1 {
			extra = err.Error()
		}
		created.finish(code, extra)
	}()
	return created.snapshot(), nil
}

func (m *JobManager) register(key, title string, argv []string) (*job, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, existing := range m.jobs {
		existing.mu.Lock()
		running := existing.key == key && existing.view.Status == "running"
		existing.mu.Unlock()
		if running {
			return nil, ErrJobRunning
		}
	}
	created := &job{key: key, view: JobView{
		ID: randomID(), Title: title, Command: strings.Join(argv, " "), Status: "running",
		ExitCode: -1, Output: []string{}, StartedAt: time.Now(),
	}}
	m.jobs[created.view.ID] = created
	m.order = append(m.order, created.view.ID)
	for len(m.order) > maxKeptJobs {
		delete(m.jobs, m.order[0])
		m.order = m.order[1:]
	}
	return created, nil
}

func (m *JobManager) Get(id string) (JobView, bool) {
	m.mu.Lock()
	found, ok := m.jobs[id]
	m.mu.Unlock()
	if !ok {
		return JobView{}, false
	}
	return found.snapshot(), true
}

// --- Job internals ---

func (j *job) collect(reader io.Reader) {
	scanner := bufio.NewScanner(reader)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		j.appendLine(scanner.Text())
	}
	io.Copy(io.Discard, reader)
}

func (j *job) appendLine(line string) {
	j.mu.Lock()
	defer j.mu.Unlock()
	j.view.Output = append(j.view.Output, line)
	if len(j.view.Output) > maxOutputLines {
		j.view.Output = j.view.Output[len(j.view.Output)-maxOutputLines:]
	}
}

func (j *job) finish(code int, message string) {
	if message != "" {
		j.appendLine(message)
	}
	j.mu.Lock()
	defer j.mu.Unlock()
	now := time.Now()
	j.view.ExitCode = code
	j.view.FinishedAt = &now
	if code == 0 {
		j.view.Status = "success"
	} else {
		j.view.Status = "failed"
	}
}

func (j *job) snapshot() JobView {
	j.mu.Lock()
	defer j.mu.Unlock()
	view := j.view
	view.Output = append([]string{}, j.view.Output...)
	return view
}

func randomID() string {
	buf := make([]byte, 6)
	rand.Read(buf)
	return hex.EncodeToString(buf)
}
