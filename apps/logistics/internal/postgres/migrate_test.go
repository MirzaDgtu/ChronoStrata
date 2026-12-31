package postgres

import (
	"errors"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
)

func TestLogisticsIsolation(t *testing.T) {
	url := os.Getenv("TEST_LOGISTICS_DATABASE_URL")
	if url == "" {
		t.Skip("requires make logistics-integration")
	}
	ctx := t.Context()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for range 2 {
		if err := Migrate(ctx, db); err != nil {
			t.Fatal(err)
		}
	}
	var count int
	if err := db.QueryRow(ctx, "select count(*) from origins where city='Дербент' and address is null and active").Scan(&count); err != nil || count != 1 {
		t.Fatalf("origin count %d: %v", count, err)
	}
	var lag bool
	if err := db.QueryRow(ctx, "select exists(select from event_lag where pending_since < now()-interval '1 minute')").Scan(&lag); err != nil || lag {
		t.Fatalf("unexpected backlog: %v", err)
	}
	api, err := pgxpool.New(ctx, os.Getenv("TEST_API_AS_LOGISTICS"))
	if err != nil {
		t.Fatal(err)
	}
	defer api.Close()
	_, err = api.Exec(ctx, "select * from orders limit 1")
	var pg *pgconn.PgError
	if !errors.As(err, &pg) || (pg.Code != "28P01" && pg.Code != "28000" && pg.Code != "42501") {
		t.Fatalf("expected permission or authentication failure, got %v", err)
	}
}
