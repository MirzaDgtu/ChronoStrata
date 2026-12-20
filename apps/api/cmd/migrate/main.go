package main

import (
	"context"
	"database/sql"
	"log"
	"os"
	"time"

	"github.com/MirzaDgtu/ChronoStrata/internal/config"
	"github.com/MirzaDgtu/ChronoStrata/internal/postgres"
	_ "github.com/jackc/pgx/v5/stdlib"
)

func main() {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		databaseURL = config.LocalDatabaseURL
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	db, err := sql.Open("pgx", databaseURL)
	if err != nil {
		log.Fatal("cannot open database, check DATABASE_URL")
	}
	defer db.Close()
	if err := postgres.Migrate(ctx, db); err != nil {
		log.Fatalf("migrate database: %v", err)
	}
	log.Print("migrations applied")
}
