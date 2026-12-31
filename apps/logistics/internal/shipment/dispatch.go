package shipment

import (
	"context"
	"errors"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/providers"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"time"
)

func RetryLookup(ctx context.Context, lookup func() error) error {
	var err error
	for i := range 3 {
		if i != 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(time.Duration(i) * 50 * time.Millisecond):
			}
		}
		if err = lookup(); err == nil {
			return nil
		}
	}
	return err
}
func Dispatch(ctx context.Context, db *pgxpool.Pool, p providers.Automatic, r providers.Dispatch) error {
	if r.Reference == "" || r.ShipmentID == "" {
		return conflict
	}
	// Reserve the only create attempt before doing I/O. Even a crash before Create requires reconciliation.
	tag, err := db.Exec(ctx, "insert into dispatch_attempts(shipment_id,reference,state) values($1,$2,'reconciliation_required') on conflict(shipment_id) do nothing", r.ShipmentID, r.Reference)
	if err != nil {
		return err
	}
	var receipt providers.Receipt
	if tag.RowsAffected() == 1 {
		receipt, err = p.Create(ctx, r)
		if errors.Is(err, providers.Rejected) {
			_, writeErr := db.Exec(ctx, "update dispatch_attempts set state='rejected' where shipment_id=$1", r.ShipmentID)
			return errors.Join(err, writeErr)
		}
	} else {
		var ref, state string
		if err := db.QueryRow(ctx, "select reference,state from dispatch_attempts where shipment_id=$1", r.ShipmentID).Scan(&ref, &state); err != nil {
			return err
		}
		if ref != r.Reference || state == "manual" || state == "rejected" {
			return conflict
		}
		if state == "accepted" || state == "delivered" {
			return nil
		}
		err = RetryLookup(ctx, func() error { var e error; receipt, e = p.Lookup(ctx, ref); return e })
		if err != nil || receipt.ExternalID == "" {
			_, writeErr := db.Exec(ctx, "update dispatch_attempts set state='operator_review' where shipment_id=$1 and state='reconciliation_required'", r.ShipmentID)
			return errors.Join(conflict, err, writeErr)
		}
	}
	if err != nil {
		return err
	}
	if receipt.ExternalID == "" || receipt.Label == "" {
		return conflict
	}
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, "update dispatch_attempts set state='accepted',external_id=$2 where shipment_id=$1 and state in ('operator_review','reconciliation_required')", r.ShipmentID, receipt.ExternalID)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		_, err = tx.Exec(ctx, "insert into shipment_labels values($1,$2)", r.ShipmentID, receipt.Label)
		return err
	})
}

// Webhook applies a normalized event after channel-specific verification.
func Webhook(ctx context.Context, db *pgxpool.Pool, id, key, state string) error {
	if key == "" || state != "delivered" {
		return conflict
	}
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, "insert into provider_events values($1,$2) on conflict do nothing", id, key)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		_, err = tx.Exec(ctx, "update dispatch_attempts set state='delivered' where shipment_id=$1 and state='accepted'", id)
		return err
	})
}
