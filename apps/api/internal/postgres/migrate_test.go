package postgres

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

func TestMigrateCreatesFoundationSchemaAndCanRepeat(t *testing.T) {
	db := newTestDatabase(t)
	ctx := context.Background()

	if err := Migrate(ctx, db); err != nil {
		t.Fatalf("first Migrate() error = %v", err)
	}
	if err := Migrate(ctx, db); err != nil {
		t.Fatalf("second Migrate() error = %v", err)
	}

	wantTables := []string{
		"tariff_profiles", "model_files", "model_versions", "quotes", "quote_items",
		"orders", "payments", "refunds", "printers", "spools", "reservations",
		"reservation_items", "production_jobs", "production_job_items", "print_attempts",
		"print_attempt_items", "shipments", "state_events", "idempotency_records",
	}
	for _, table := range wantTables {
		var exists bool
		err := db.QueryRowContext(ctx, `
			SELECT EXISTS (
				SELECT 1 FROM information_schema.tables
				WHERE table_schema = current_schema() AND table_name = $1
			)`, table).Scan(&exists)
		if err != nil {
			t.Fatalf("check table %s: %v", table, err)
		}
		if !exists {
			t.Errorf("table %s does not exist", table)
		}
	}
}

func TestFoundationConstraints(t *testing.T) {
	db := newTestDatabase(t)
	ctx := context.Background()
	if err := Migrate(ctx, db); err != nil {
		t.Fatalf("Migrate() error = %v", err)
	}
	fixture := createFixture(t, db)

	tests := []struct {
		name       string
		query      string
		args       []any
		constraint string
	}{
		{
			name: "invalid order state",
			query: `INSERT INTO orders (quote_id, state, currency, party_price, delivery_price, grand_total)
				VALUES ($1, 'paid', 'RUB', 100, 0, 100)`,
			args: []any{fixture.quoteID}, constraint: "orders_state_check",
		},
		{
			name: "negative quote money",
			query: `INSERT INTO quotes (model_version_id, tariff_profile_id, version, state, currency, input_snapshot, output_snapshot, party_price, delivery_price, grand_total, expires_at)
				VALUES ($1, $2, 2, 'offered', 'RUB', '{}', '{}', -1, 1, 0, now() + interval '1 hour')`,
			args: []any{fixture.modelVersionID, fixture.tariffID}, constraint: "quotes_party_price_check",
		},
		{
			name:  "nonpositive quote quantity",
			query: `INSERT INTO quote_items (quote_id, part_key, quantity) VALUES ($1, 'body', 0)`,
			args:  []any{fixture.quoteID}, constraint: "quote_items_quantity_check",
		},
		{
			name: "order references missing quote",
			query: `INSERT INTO orders (quote_id, state, currency, party_price, delivery_price, grand_total)
				VALUES ('00000000-0000-0000-0000-000000000001', 'awaiting_payment', 'RUB', 100, 0, 100)`,
			constraint: "orders_quote_id_fkey",
		},
		{
			name: "attempt references missing job",
			query: `INSERT INTO print_attempts (job_id, attempt_number, state)
				VALUES ('00000000-0000-0000-0000-000000000001', 1, 'created')`,
			constraint: "print_attempts_job_id_fkey",
		},
		{
			name: "shipment references missing order",
			query: `INSERT INTO shipments (order_id, state)
				VALUES ('00000000-0000-0000-0000-000000000001', 'pending')`,
			constraint: "shipments_order_id_fkey",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := db.ExecContext(ctx, tt.query, tt.args...)
			if err == nil {
				t.Fatal("insert succeeded, want constraint violation")
			}
			if !strings.Contains(err.Error(), tt.constraint) {
				t.Fatalf("error = %v, want constraint %s", err, tt.constraint)
			}
		})
	}

	var reservationID string
	err := db.QueryRowContext(ctx, `
		INSERT INTO reservations (quote_id, printer_id, state, starts_at, ends_at, expires_at)
		VALUES ($1, $2, 'active', now() + interval '2 hours', now() + interval '3 hours', now() + interval '1 hour')
		RETURNING id`, fixture.quoteID, fixture.printerID).Scan(&reservationID)
	if err != nil {
		t.Fatalf("create reservation: %v", err)
	}
	_, err = db.ExecContext(ctx, `
		INSERT INTO reservation_items (reservation_id, spool_id, milligrams)
		VALUES ($1, $2, -1)`, reservationID, fixture.spoolID)
	if err == nil || !strings.Contains(err.Error(), "reservation_items_milligrams_check") {
		t.Fatalf("negative reservation quantity error = %v", err)
	}
}

func TestActivePrinterReservationsCannotOverlap(t *testing.T) {
	db := newTestDatabase(t)
	ctx := context.Background()
	if err := Migrate(ctx, db); err != nil {
		t.Fatalf("Migrate() error = %v", err)
	}
	fixture := createFixture(t, db)

	_, err := db.ExecContext(ctx, `
		INSERT INTO reservations (quote_id, printer_id, state, starts_at, ends_at, expires_at)
		VALUES ($1, $2, 'active', now() + interval '2 hours', now() + interval '4 hours', now() + interval '1 hour')`,
		fixture.quoteID, fixture.printerID)
	if err != nil {
		t.Fatalf("create first reservation: %v", err)
	}
	_, err = db.ExecContext(ctx, `
		INSERT INTO reservations (quote_id, printer_id, state, starts_at, ends_at, expires_at)
		VALUES ($1, $2, 'active', now() + interval '3 hours', now() + interval '5 hours', now() + interval '1 hour')`,
		fixture.quoteID, fixture.printerID)
	if err == nil || !strings.Contains(err.Error(), "reservations_no_active_overlap") {
		t.Fatalf("overlapping reservation error = %v", err)
	}
}

type testFixture struct {
	tariffID       string
	modelVersionID string
	quoteID        string
	printerID      string
	spoolID        string
}

func createFixture(t *testing.T, db *sql.DB) testFixture {
	t.Helper()
	ctx := context.Background()
	var fixture testFixture
	err := db.QueryRowContext(ctx, `
		INSERT INTO tariff_profiles (version, currency, snapshot)
		VALUES ('v1', 'RUB', '{}') RETURNING id`).Scan(&fixture.tariffID)
	if err != nil {
		t.Fatalf("create tariff: %v", err)
	}
	var modelID string
	err = db.QueryRowContext(ctx, `INSERT INTO model_files DEFAULT VALUES RETURNING id`).Scan(&modelID)
	if err != nil {
		t.Fatalf("create model: %v", err)
	}
	err = db.QueryRowContext(ctx, `
		INSERT INTO model_versions (model_file_id, version, state, storage_key)
		VALUES ($1, 1, 'ready', 'models/test.stl') RETURNING id`, modelID).Scan(&fixture.modelVersionID)
	if err != nil {
		t.Fatalf("create model version: %v", err)
	}
	err = db.QueryRowContext(ctx, `
		INSERT INTO quotes (model_version_id, tariff_profile_id, version, state, currency, input_snapshot, output_snapshot, party_price, delivery_price, grand_total, expires_at)
		VALUES ($1, $2, 1, 'accepted', 'RUB', '{}', '{}', 100, 0, 100, now() + interval '1 hour') RETURNING id`,
		fixture.modelVersionID, fixture.tariffID).Scan(&fixture.quoteID)
	if err != nil {
		t.Fatalf("create quote: %v", err)
	}
	err = db.QueryRowContext(ctx, `
		INSERT INTO printers (name, state, build_x_mm, build_y_mm, build_z_mm, nozzle_mm)
		VALUES ('printer-1', 'active', 256, 256, 256, 0.4) RETURNING id`).Scan(&fixture.printerID)
	if err != nil {
		t.Fatalf("create printer: %v", err)
	}
	err = db.QueryRowContext(ctx, `
		INSERT INTO spools (material, color, remaining_milligrams, price_per_kilogram)
		VALUES ('PLA', 'black', 1000000, 10000) RETURNING id`).Scan(&fixture.spoolID)
	if err != nil {
		t.Fatalf("create spool: %v", err)
	}
	return fixture
}

func newTestDatabase(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("pgx", testDatabaseURL(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func testDatabaseURL(t *testing.T) string {
	t.Helper()
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx := context.Background()
	root, err := sql.Open("pgx", databaseURL)
	if err != nil {
		t.Fatalf("open root database: %v", err)
	}
	schema := fmt.Sprintf("foundation_test_%d", time.Now().UnixNano())
	if _, err := root.ExecContext(ctx, `CREATE SCHEMA `+schema); err != nil {
		root.Close()
		t.Fatalf("create test schema: %v", err)
	}

	parsed, err := url.Parse(databaseURL)
	if err != nil {
		root.Close()
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	query := parsed.Query()
	query.Set("search_path", schema)
	parsed.RawQuery = query.Encode()
	t.Cleanup(func() {
		defer root.Close()
		if _, err := root.ExecContext(context.Background(), `DROP SCHEMA `+schema+` CASCADE`); err != nil {
			t.Errorf("drop test schema: %v", err)
		}
	})
	return parsed.String()
}
