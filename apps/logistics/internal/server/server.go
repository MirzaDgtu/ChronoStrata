package server

import (
	"context"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/postgres"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

func Run(worker bool) error {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	db, err := postgres.Open(ctx)
	if err != nil {
		return err
	}
	defer db.Close()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		c, stop := context.WithTimeout(r.Context(), time.Second)
		defer stop()
		var lag bool
		if err := db.QueryRow(c, "select exists(select from event_lag where pending_since < now()-interval '1 minute')").Scan(&lag); err != nil {
			http.Error(w, "database unavailable", 503)
			return
		}
		if lag {
			http.Error(w, "event processing delayed", 503)
			return
		}
		if worker {
			conn, err := (&net.Dialer{}).DialContext(c, "tcp", strings.Split(os.Getenv("KAFKA_BROKERS"), ",")[0])
			if err != nil {
				http.Error(w, "events unavailable", 503)
				return
			}
			conn.Close()
		}
		w.WriteHeader(200)
	})
	srv := &http.Server{Addr: ":8081", Handler: mux, ReadHeaderTimeout: 3 * time.Second}
	go func() {
		<-ctx.Done()
		if err := srv.Close(); err != nil {
			slog.Warn("closing probe server")
		}
	}()
	err = srv.ListenAndServe()
	if ctx.Err() != nil {
		return nil
	}
	return err
}
