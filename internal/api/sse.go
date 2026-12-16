package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"
)

const (
	pollInterval = 500 * time.Millisecond
	heartbeat    = 15 * time.Second
)

// snapshot is one read of a workflow's state for streaming.
type snapshot[T any] struct {
	value   T
	version int64
	final   bool
}

// streamSSE sends an "update" event on each version change, retrying transient errors, until the state is final or the client leaves.
func streamSSE[T any](w http.ResponseWriter, r *http.Request, fetch func(context.Context) (snapshot[T], error)) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, fmt.Errorf("streaming unsupported by %T", w))
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	ticker := time.NewTicker(pollInterval)
	defer ticker.Stop()
	lastVersion, lastSent := int64(-1), time.Now()
	for {
		snap, err := fetch(r.Context())
		switch {
		case err != nil && isTransient(err):
			slog.Debug("stream fetch failed; retrying", "error", err)
		case err != nil:
			_, body := toErrorBody(err)
			if err := writeEvent(w, flusher, "failure", body); err != nil {
				slog.Debug("client left before failure event", "error", err)
			}
			return
		case snap.version != lastVersion:
			if writeEvent(w, flusher, "update", snap.value) != nil {
				return
			}
			lastVersion, lastSent = snap.version, time.Now()
		}
		if time.Since(lastSent) > heartbeat {
			if writeComment(w, flusher, "ping") != nil {
				return
			}
			lastSent = time.Now()
		}
		if err == nil && snap.final {
			return
		}
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
		}
	}
}

func writeEvent(w http.ResponseWriter, flusher http.Flusher, event string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return writeFrame(w, flusher, fmt.Sprintf("event: %s\ndata: %s\n\n", event, data))
}

func writeComment(w http.ResponseWriter, flusher http.Flusher, text string) error {
	return writeFrame(w, flusher, fmt.Sprintf(": %s\n\n", text))
}

// writeFrame writes one SSE frame and flushes it to the client.
func writeFrame(w http.ResponseWriter, flusher http.Flusher, frame string) error {
	if _, err := io.WriteString(w, frame); err != nil {
		return err
	}
	flusher.Flush()
	return nil
}
