package logisticsbus

import (
	"context"
	"crypto/rand"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/transport"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/proto"
	"time"
)

func Enqueue(ctx context.Context, tx pgx.Tx, e *v1.Event) error {
	e.SchemaVersion = 1
	e.EventId = rand.Text()
	e.OccurredAt = time.Now().Unix()
	raw, err := proto.Marshal(e)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, "insert into logistics_outbox(event_id,order_id,payload) values($1,$2,$3)", e.EventId, e.OrderId, raw)
	return err
}
func Publish(ctx context.Context, db *pgxpool.Pool, b *transport.Broker) error {
	var id, order string
	var raw []byte
	err := db.QueryRow(ctx, "select event_id,order_id,payload from logistics_outbox where published_at is null order by created_at limit 1").Scan(&id, &order, &raw)
	if err != nil {
		return err
	}
	if err := b.Publish(ctx, transport.Logistics, order, raw); err != nil {
		return err
	}
	_, err = db.Exec(ctx, "update logistics_outbox set published_at=clock_timestamp() where event_id=$1", id)
	return err
}
