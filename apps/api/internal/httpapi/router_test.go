package httpapi

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type pingFunc func(context.Context) error

func (f pingFunc) Ping(ctx context.Context) error { return f(ctx) }

func TestProbes(t *testing.T) {
	for _, tc := range []struct {
		path   string
		status int
		ping   pingFunc
	}{
		{"/livez", 200, nil}, {"/missing", 404, nil},
		{"/access/secret", 404, nil},
		{"/readyz", 200, func(context.Context) error { return nil }},
		{"/readyz", 503, func(context.Context) error { return errors.New("secret") }},
		{"/readyz", 503, func(ctx context.Context) error {
			deadline, ok := ctx.Deadline()
			if !ok || time.Until(deadline) > time.Second || time.Until(deadline) < 900*time.Millisecond {
				t.Fatal("expected one second deadline")
			}
			<-ctx.Done()
			return ctx.Err()
		}},
	} {
		var logs bytes.Buffer
		r := NewRouter(tc.ping, slog.New(slog.NewJSONHandler(&logs, nil)))
		w := httptest.NewRecorder()
		req := httptest.NewRequest("GET", tc.path+"?key=secret", nil)
		req.Header.Set("X-Request-Id", "secret")
		r.ServeHTTP(w, req)
		id := w.Header().Get("X-Request-Id")
		if w.Code != tc.status || id == "" || !strings.Contains(logs.String(), id) || strings.Contains(logs.String()+w.Body.String(), "secret") {
			t.Errorf("%s: %d, logs %s", tc.path, w.Code, logs.String())
		}
	}
}
