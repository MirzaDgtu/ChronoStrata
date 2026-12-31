package logisticsbus

import (
	"context"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/transport"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
	"time"
)

func TestPublish(t *testing.T) {
	url := os.Getenv("TEST_LOGISTICS_DATABASE_URL")
	if url == "" {
		t.Skip("integration")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	b, err := transport.New(os.Getenv("KAFKA_BROKERS"), transport.Orders, "test-source", os.Getenv("LOGISTICS_TOKEN"))
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	err = pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		return Enqueue(ctx, tx, &v1.Event{OrderId: "test-replay", AggregateId: "test-ready", Revision: 1, Payload: &v1.Event_ShipmentReady{ShipmentReady: &v1.ShipmentStatus{ShipmentId: "test-ready"}}})
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := Publish(ctx, db, b); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := db.QueryRow(ctx, "select count(*) from logistics_outbox where published_at is null").Scan(&n); err != nil || n != 0 {
		t.Fatalf("%d pending: %v", n, err)
	}
}
