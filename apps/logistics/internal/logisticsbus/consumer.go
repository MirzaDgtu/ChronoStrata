package logisticsbus

import (
	"context"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/transport"
	"github.com/jackc/pgx/v5/pgxpool"
	"log/slog"
	"os"
	"time"
)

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
	if err := b.Consume(ctx, func(c context.Context, e *v1.Event) error { return Receive(c, db, e, apply) }); err != nil && ctx.Err() == nil {
		slog.Warn("retrying event from last committed offset")
	}
	cancel()
	<-done
}
