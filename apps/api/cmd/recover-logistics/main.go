package main

import (
	"context"
	"errors"
	"github.com/MirzaDgtu/ChronoStrata/internal/logistics"
	"github.com/MirzaDgtu/ChronoStrata/internal/postgres"
	"github.com/MirzaDgtu/ChronoStrata/internal/shop"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"log/slog"
	"os"
	"time"
)

func main() {
	if err := run(); err != nil {
		slog.Error("reconciliation failed", "report", err)
		os.Exit(1)
	}
	slog.Info("logistics projections verified")
}
func run() error {
	if os.Getenv("PAUSE_ORDERS") != "1" || os.Getenv("DISPATCH_PAUSED") != "1" {
		return errors.New("pause orders and dispatch first")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	pool, err := postgres.NewPool(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return errors.New("database configuration")
	}
	defer pool.Close()
	conn, err := logistics.Dial(os.Getenv("LOGISTICS_TARGET"), os.Getenv("LOGISTICS_TOKEN"))
	if err != nil {
		return err
	}
	defer conn.Close()
	return logistics.Recover(ctx, pool, v1.NewLogisticsClient(conn), shop.ApplyShipment)
}
