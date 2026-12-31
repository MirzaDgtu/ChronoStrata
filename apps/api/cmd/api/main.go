package main

import (
	"context"
	"errors"
	"github.com/MirzaDgtu/ChronoStrata/internal/logistics"
	"github.com/MirzaDgtu/ChronoStrata/internal/logisticsbus"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"google.golang.org/grpc"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"

	"github.com/MirzaDgtu/ChronoStrata/internal/access"
	"github.com/MirzaDgtu/ChronoStrata/internal/config"
	"github.com/MirzaDgtu/ChronoStrata/internal/httpapi"
	"github.com/MirzaDgtu/ChronoStrata/internal/postgres"
	"github.com/MirzaDgtu/ChronoStrata/internal/shop"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(logger); err != nil {
		logger.Error("API stopped", "error", err)
		os.Exit(1)
	}
}

func run(logger *slog.Logger) error {
	cfg, err := config.Load(os.LookupEnv)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	pool, err := postgres.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return errors.New("cannot initialize pool, check DATABASE_URL")
	}
	defer pool.Close()
	service, err := access.New(ctx, pool)
	if err != nil {
		return err
	}
	stopWorker, err := service.StartWorker(ctx, logger)
	if err != nil {
		return err
	}
	defer stopWorker()
	if addr := os.Getenv("DISPATCH_CONTACTS_ADDR"); addr != "" {
		secret := os.Getenv("DISPATCH_CONTACTS_TOKEN")
		if len(secret) < 32 {
			return errors.New("missing contacts token")
		}
		l, err := net.Listen("tcp", addr)
		if err != nil {
			return err
		}
		rpc := grpc.NewServer()
		v1.RegisterDispatchContactsServer(rpc, &logistics.Contacts{Pool: pool, Secret: secret})
		defer rpc.Stop()
		go func() {
			if err := rpc.Serve(l); err != nil {
				logger.Error("contacts unavailable")
				stop()
			}
		}()
	}
	cleanup, cancelCleanup := context.WithCancel(ctx)
	if os.Getenv("KAFKA_BROKERS") != "" {
		eventsDone := make(chan struct{})
		go func() { defer close(eventsDone); logisticsbus.Run(cleanup, pool, shop.ApplyShipment) }()
		defer func() { cancelCleanup(); <-eventsDone }()
	}
	go service.RunMail(cleanup, logger)
	mailDone := make(chan struct{})
	go func() { defer close(mailDone); shop.Run(cleanup, pool, logger) }()
	defer func() { cancelCleanup(); <-mailDone }()
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		service.RunCleanup(cleanup, func() { logger.Warn("access cleanup failed") })
	}()
	defer func() { cancelCleanup(); <-stopped }()
	server := &http.Server{
		Addr: cfg.HTTPAddr, Handler: httpapi.NewRouter(pool, logger, service.Register),
		ReadHeaderTimeout: cfg.ReadHeaderTimeout, ReadTimeout: cfg.ReadTimeout,
		WriteTimeout: cfg.WriteTimeout, IdleTimeout: cfg.IdleTimeout,
	}
	done := make(chan error, 1)
	go func() { done <- server.ListenAndServe() }()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		stop()
		shutdown, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
		defer cancel()
		return server.Shutdown(shutdown)
	}
}
