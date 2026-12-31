package server

import (
	"context"
	"errors"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/logisticsbus"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/postgres"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/quote"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/shipment"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

type rpcService struct{ *quote.Service }

func (s *rpcService) GetPlanSnapshot(ctx context.Context, in *v1.PlanRequest) (*v1.PlanSnapshot, error) {
	out, err := shipment.Snapshot(ctx, s.DB, in.PlanId)
	if err != nil {
		return nil, status.Error(codes.Unavailable, "snapshot unavailable")
	}
	return out, nil
}
func (s *rpcService) ConfirmHandover(ctx context.Context, req *v1.HandoverRequest) (*v1.Shipment, error) {
	return shipment.Confirm(ctx, s.DB, req)
}
func configured(worker bool) bool {
	if len(os.Getenv("LOGISTICS_TOKEN")) < 32 {
		return false
	}
	if worker {
		return os.Getenv("KAFKA_BROKERS") != ""
	}
	return os.Getenv("LOGISTICS_GRPC_ADDR") != ""
}
func Run(worker bool) error {
	if !configured(worker) {
		return errors.New("missing logistics configuration")
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	db, err := postgres.Open(ctx)
	if err != nil {
		return err
	}
	defer db.Close()
	if worker {
		if os.Getenv("LOGISTICS_SANDBOX") == "1" && os.Getenv("DISPATCH_CONTACTS_TARGET") != "" {
			dispatchDone := make(chan struct{})
			go func() { defer close(dispatchDone); shipment.Poll(ctx, db) }()
			defer func() { cancel(); <-dispatchDone }()
		}
		done := make(chan struct{})
		go func() { defer close(done); defer cancel(); logisticsbus.Run(ctx, db, shipment.Apply) }()
		defer func() { cancel(); <-done }()
	} else {
		listener, err := net.Listen("tcp", os.Getenv("LOGISTICS_GRPC_ADDR"))
		if err != nil {
			return err
		}
		rpc := grpc.NewServer(grpc.UnaryInterceptor(quote.Authorize(os.Getenv("LOGISTICS_TOKEN"))))
		v1.RegisterLogisticsServer(rpc, &rpcService{&quote.Service{DB: db}})
		defer rpc.Stop()
		go func() {
			if err := rpc.Serve(listener); err != nil {
				slog.Error("grpc listener failed")
				cancel()
			}
		}()
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /metrics", report(db))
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
