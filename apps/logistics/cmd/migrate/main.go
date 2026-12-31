package main

import (
	"context"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/postgres"
	"log/slog"
	"os"
	"time"
)

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	db, err := postgres.Open(ctx)
	if err != nil {
		slog.Error("invalid database configuration")
		os.Exit(1)
	}
	defer db.Close()
	if err := postgres.Migrate(ctx, db); err != nil {
		slog.Error("logistics migration failed")
		os.Exit(1)
	}
}
