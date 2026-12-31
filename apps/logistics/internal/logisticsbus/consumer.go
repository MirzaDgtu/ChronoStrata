package logisticsbus

import (
	"context"
	"errors"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/transport"
	"github.com/jackc/pgx/v5/pgxpool"
	"log/slog"
	"os"
	"sync/atomic"
	"time"
)

var ConsumerDelay atomic.Int64

func Run(ctx context.Context, db *pgxpool.Pool, apply Apply) {
	for ctx.Err() == nil {
		b, err := transport.New(os.Getenv("KAFKA_BROKERS"), transport.Orders, "chronostrata-logistics-v1", os.Getenv("LOGISTICS_TOKEN"))
		if err != nil {
			slog.Error("invalid event configuration")
			return
		}
		serve(ctx, db, b, apply)
		b.Close()
		if ctx.Err() == nil {
			slog.Warn("event processing interrupted")
			time.Sleep(time.Second)
		}
	}
}
func consume(ctx context.Context, db *pgxpool.Pool, e *v1.Event, apply Apply) error {
	if err := Receive(ctx, db, e, apply); err != nil {
		// Failed business transactions roll back the inbox row. Preserve the first
		// failure independently until this exact event is applied.
		_, saveErr := db.Exec(ctx, `insert into consumer_lag(stream,pending_since)
 values($1,least(now(),to_timestamp($2))) on conflict do nothing`, e.EventId, e.OccurredAt)
		return errors.Join(err, saveErr)
	}
	ConsumerDelay.Store(max(0, time.Now().Unix()-e.OccurredAt))
	_, err := db.Exec(ctx, "delete from consumer_lag where stream=$1", e.EventId)
	return err
}

func serve(ctx context.Context, db *pgxpool.Pool, b *transport.Broker, apply Apply) {
	ctx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		for ctx.Err() == nil {
			if err := Publish(ctx, db, b); err != nil {
				select {
				case <-ctx.Done():
					return
				case <-time.After(250 * time.Millisecond):
				}
			}
		}
	}()
	if err := b.Consume(ctx, func(c context.Context, e *v1.Event) error {
		return consume(c, db, e, apply)
	}); err != nil && ctx.Err() == nil {
		slog.Warn("retrying event from last committed offset")
	}
	cancel()
	<-done
}
