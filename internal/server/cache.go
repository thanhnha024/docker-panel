package server

import (
	"sync"
	"time"
)

const (
	statsTTL = 10 * time.Second
	diskTTL  = 120 * time.Second
)

type ttlCache[T any] struct {
	mu    sync.Mutex
	now   func() time.Time
	at    time.Time
	value T
	err   error
	have  bool
}

func (c *ttlCache[T]) clock() time.Time {
	if c.now != nil {
		return c.now()
	}
	return time.Now()
}

// --- Cached reads ---

func (c *ttlCache[T]) Get(ttl time.Duration, force bool, fetch func() (T, error)) (T, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !force && c.have && c.err == nil && c.clock().Sub(c.at) < ttl {
		return c.value, nil
	}
	value, err := fetch()
	if err != nil {
		var zero T
		c.value, c.err, c.have = zero, err, false
		return zero, err
	}
	c.value, c.err, c.have, c.at = value, nil, true, c.clock()
	return value, nil
}

func (c *ttlCache[T]) Peek() (T, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.value, c.have
}
