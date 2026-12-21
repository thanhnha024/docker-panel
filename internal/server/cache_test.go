package server

import (
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func newFakeClockCache() (*ttlCache[int], *time.Time) {
	clock := time.Unix(1000, 0)
	cache := &ttlCache[int]{now: func() time.Time { return clock }}
	return cache, &clock
}

func TestCacheServesWithinTTLAndRefetchesAfter(t *testing.T) {
	cache, clock := newFakeClockCache()
	calls := 0
	fetch := func() (int, error) { calls++; return calls, nil }

	first, _ := cache.Get(10*time.Second, false, fetch)
	*clock = clock.Add(9 * time.Second)
	second, _ := cache.Get(10*time.Second, false, fetch)
	if first != 1 || second != 1 || calls != 1 {
		t.Errorf("within ttl: first=%d second=%d calls=%d", first, second, calls)
	}
	*clock = clock.Add(2 * time.Second)
	third, _ := cache.Get(10*time.Second, false, fetch)
	if third != 2 || calls != 2 {
		t.Errorf("after ttl: third=%d calls=%d", third, calls)
	}
}

func TestCacheForceRefreshes(t *testing.T) {
	cache, _ := newFakeClockCache()
	calls := 0
	fetch := func() (int, error) { calls++; return calls, nil }
	cache.Get(time.Hour, false, fetch)
	value, _ := cache.Get(time.Hour, true, fetch)
	if value != 2 || calls != 2 {
		t.Errorf("value=%d calls=%d", value, calls)
	}
}

func TestCacheDoesNotKeepErrors(t *testing.T) {
	cache, _ := newFakeClockCache()
	calls := 0
	_, err := cache.Get(time.Hour, false, func() (int, error) { calls++; return 0, errors.New("boom") })
	if err == nil {
		t.Fatal("expected error")
	}
	value, err := cache.Get(time.Hour, false, func() (int, error) { calls++; return 7, nil })
	if err != nil || value != 7 || calls != 2 {
		t.Errorf("value=%d err=%v calls=%d", value, err, calls)
	}
}

func TestCacheSingleFlight(t *testing.T) {
	cache := &ttlCache[int]{}
	var calls atomic.Int32
	release := make(chan struct{})
	fetch := func() (int, error) {
		calls.Add(1)
		<-release
		return 42, nil
	}
	var wg sync.WaitGroup
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if value, _ := cache.Get(time.Minute, false, fetch); value != 42 {
				t.Errorf("value=%d", value)
			}
		}()
	}
	time.Sleep(50 * time.Millisecond)
	close(release)
	wg.Wait()
	if calls.Load() != 1 {
		t.Errorf("fetch ran %d times", calls.Load())
	}
}

func TestCachePeekReturnsLastValueWithoutFetching(t *testing.T) {
	cache, _ := newFakeClockCache()
	if _, ok := cache.Peek(); ok {
		t.Error("empty cache reported a value")
	}
	cache.Get(time.Second, false, func() (int, error) { return 5, nil })
	if value, ok := cache.Peek(); !ok || value != 5 {
		t.Errorf("value=%d ok=%v", value, ok)
	}
}
