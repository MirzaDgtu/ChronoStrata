package logisticsbus

import (
	"context"
	"errors"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/proto"
)

type Apply func(context.Context, pgx.Tx, *v1.Event) error

func Receive(ctx context.Context, db *pgxpool.Pool, event *v1.Event, apply Apply) error {
	data, err := proto.Marshal(event)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "select pg_advisory_xact_lock(hashtextextended($1,0))", event.AggregateId); err != nil {
			return err
		}
		var reason *string
		if event.SchemaVersion != 1 || event.Payload == nil || event.Revision < 1 || event.AggregateId == "" || event.OrderId == "" || event.EventId == "" {
			msg := "unsupported schema or invalid envelope"
			reason = &msg
		}
		tag, err := tx.Exec(ctx, `insert into logistics_inbox(event_id,aggregate_id,revision,payload,reason)
 values($1,$2,$3,$4,$5) on conflict do nothing`, event.EventId, event.AggregateId, event.Revision, data, reason)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 || reason != nil {
			return nil
		}
		// Drain contiguous revisions only. Missing predecessors remain visible for reconciliation.
		for {
			var raw []byte
			err := tx.QueryRow(ctx, `select payload from logistics_inbox where aggregate_id=$1 and reason is null and applied_at is null and
 revision=(select coalesce(max(revision),0)+1 from logistics_inbox where aggregate_id=$1 and applied_at is not null)`, event.AggregateId).Scan(&raw)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
			var next v1.Event
			if err := proto.Unmarshal(raw, &next); err != nil {
				return err
			}
			if err := apply(ctx, tx, &next); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, "update logistics_inbox set applied_at=clock_timestamp() where event_id=$1", next.EventId); err != nil {
				return err
			}
		}
	})
}
