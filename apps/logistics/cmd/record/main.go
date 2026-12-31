// Command record saves operator-verified sandbox expenses, optionally with a manual tracking number.
package main

import (
	"context"
	"flag"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/postgres"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/providers/manual"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/shipment"
	"github.com/jackc/pgx/v5"
	"log/slog"
	"os"
	"time"
)

func main() {
	var e manual.Entry
	var grams int64
	flag.StringVar(&e.ID, "shipment", "", "shipment id")
	flag.StringVar(&e.Actor, "actor", "", "operator id")
	flag.StringVar(&e.Track, "track", "", "verified sandbox tracking number")
	flag.Int64Var(&e.Rate, "cost", -1, "verified kopecks")
	flag.Int64Var(&grams, "grams", 0, "measured grams")
	flag.Parse()
	if os.Getenv("LOGISTICS_SANDBOX") != "1" || grams <= 0 || e.Rate < 0 || e.ID == "" || e.Track != "" && (!e.Valid() || os.Getenv("DISPATCH_PAUSED") != "1") {
		flag.Usage()
		os.Exit(2)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	db, err := postgres.Open(ctx)
	if err == nil {
		defer db.Close()
		err = pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
			if e.Track != "" {
				if err := (manual.Provider{}).Record(ctx, tx, e); err != nil {
					return err
				}
			}
			return shipment.RecordCost(ctx, tx, e.ID, grams, e.Rate)
		})
	}
	if err != nil {
		slog.Error("cost record rejected")
		os.Exit(1)
	}
}
