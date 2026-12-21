package notify

import "sync"

const maxStoredAlerts = 50

type Store struct {
	mu     sync.Mutex
	alerts []Alert
}

func NewStore() *Store {
	return &Store{}
}

func (s *Store) Add(alert Alert) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.alerts = append(s.alerts, alert)
	if len(s.alerts) > maxStoredAlerts {
		s.alerts = s.alerts[len(s.alerts)-maxStoredAlerts:]
	}
}

func (s *Store) Clear() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.alerts = nil
}

func (s *Store) List() []Alert {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Alert, len(s.alerts))
	for i, alert := range s.alerts {
		out[len(s.alerts)-1-i] = alert
	}
	return out
}
