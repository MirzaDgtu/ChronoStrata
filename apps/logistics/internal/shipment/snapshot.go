package shipment

import (
	"context"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/protobuf/proto"
)

// Only a matching manual registration or a confirmed sandbox receipt with
// its original label can release an in-flight shipment during recovery.
func verifiedDispatch(ctx context.Context, db interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, id string) (bool, error) {
	var ok bool
	err := db.QueryRow(ctx, `select exists(
 select from dispatch_attempts a
 left join manual_dispatch m using(shipment_id)
 left join sandbox_receipts r on r.reference=a.reference and r.external_id=a.external_id
 left join shipment_labels l using(shipment_id)
 where a.shipment_id=$1 and a.reference=$1 and (
   (a.state='manual' and m.tracking=a.external_id) or
   (a.state in ('accepted','delivered') and r.state in ('accepted','delivered')
      and l.label='SANDBOX '||a.external_id)))`, id).Scan(&ok)
	return ok, err
}

func Snapshot(ctx context.Context, db *pgxpool.Pool, plan string) (*v1.PlanSnapshot, error) {
	out := &v1.PlanSnapshot{PlanId: plan}
	if plan == "" {
		err := db.QueryRow(ctx, "select array(select distinct plan_id from shipments order by plan_id)").Scan(&out.PlanIds)
		return out, err
	}
	err := pgx.BeginTxFunc(ctx, db, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, "select order_id,id,state,revision from shipments where plan_id=$1", plan)
		if err != nil {
			return err
		}
		for rows.Next() {
			s := new(v1.Shipment)
			if err := rows.Scan(&out.OrderId, &s.ShipmentId, &s.State, &s.Revision); err != nil {
				rows.Close()
				return err
			}
			out.Shipments = append(out.Shipments, s)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		if len(out.Shipments) == 0 {
			return nil
		}
		for _, s := range out.Shipments {
			if s.State == "dispatch_pending" {
				s.DispatchVerified, err = verifiedDispatch(ctx, tx, s.ShipmentId)
				if err != nil {
					return err
				}
			}
		}
		rows, err = tx.Query(ctx, "select payload from logistics_outbox where order_id=$1 order by created_at", out.OrderId)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var raw []byte
			if err := rows.Scan(&raw); err != nil {
				return err
			}
			e := new(v1.Event)
			if err := proto.Unmarshal(raw, e); err != nil {
				return err
			}
			out.Events = append(out.Events, e)
		}
		return rows.Err()
	})
	return out, err
}
