package httpapi

import (
	"context"
	"net/http"
	"time"
)

type Pinger interface{ Ping(context.Context) error }

func readiness(db Pinger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), time.Second)
		defer cancel()
		if err := db.Ping(ctx); err != nil {
			w.Header().Set("Content-Type", "application/problem+json")
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(`{"status":503,"title":"Database unavailable","code":"database_unavailable"}`))
			return
		}
		w.WriteHeader(http.StatusOK)
	}
}
