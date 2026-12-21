package httpapi

import (
	"context"
	"crypto/rand"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

func NewRouter(db Pinger, logger *slog.Logger, routes ...func(chi.Router)) http.Handler {
	r := chi.NewRouter()
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			id := rand.Text()
			r = r.WithContext(context.WithValue(r.Context(), middleware.RequestIDKey, id))
			w.Header().Set("X-Request-Id", id)
			response := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			next.ServeHTTP(response, r)
			logger.InfoContext(r.Context(), "request", "request_id", id, "method", r.Method, "route", chi.RouteContext(r.Context()).RoutePattern(), "status", response.Status(), "duration", time.Since(start))
		})
	})
	r.Get("/livez", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	r.Get("/readyz", readiness(db))
	for _, register := range routes {
		r.Route("/api/v1", register)
	}
	return r
}
