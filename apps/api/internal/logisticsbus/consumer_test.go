package logisticsbus

import (
	"context"
	"errors"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/transport"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
	"time"
)

func TestReplayAfterCommit(t *testing.T) {
	if os.Getenv("TEST_LOGISTICS_DATABASE_URL") == "" {
		t.Skip("integration")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	db, err := pgxpool.New(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	crash := errors.New("simulated crash")
	calls := 0
	for range 2 {
		b, err := transport.New(os.Getenv("KAFKA_BROKERS"), transport.Logistics, "test-replay", os.Getenv("LOGISTICS_TOKEN"))
		if err != nil {
			t.Fatal(err)
		}
		err = b.Consume(ctx, func(ctx context.Context, e *v1.Event) error {
			if e.OrderId != "test-replay" {
				t.Errorf("unexpected order")
			}
			if err := Receive(ctx, db, e, func(context.Context, pgx.Tx, *v1.Event) error { calls++; return nil }); err != nil {
				return err
			}
			return crash
		})
		b.Close()
		if !errors.Is(err, crash) {
			t.Fatal(err)
		}
	}
	var n int
	if err := db.QueryRow(ctx, "select count(*) from local_mail").Scan(&n); err != nil || n != 0 || calls != 1 {
		t.Fatalf("mail=%d calls=%d err=%v", n, calls, err)
	}
}
