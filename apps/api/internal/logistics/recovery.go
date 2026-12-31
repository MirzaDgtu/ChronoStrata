package logistics

import (
	"context"
	"errors"
	"fmt"
	"github.com/MirzaDgtu/ChronoStrata/internal/logisticsbus"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc"
	"google.golang.org/protobuf/proto"
)

var mismatch = errors.New("manual carrier reconciliation required")

func Compare(plan string, local map[string]int64, s *v1.PlanSnapshot) ([]string, error) {
	if plan == "" || plan != s.GetPlanId() || len(local) != len(s.Shipments) || len(local) == 0 {
		return nil, mismatch
	}
	var missing []string
	seen := map[string]bool{}
	for _, remote := range s.Shipments {
		if remote.GetState() == "dispatch_pending" && !remote.DispatchVerified {
			return nil, fmt.Errorf("shipment %s: %w", remote.ShipmentId, mismatch)
		}
		rev, ok := local[remote.ShipmentId]
		if !ok || seen[remote.ShipmentId] || rev > remote.Revision {
			return nil, mismatch
		}
		seen[remote.ShipmentId] = true
		if rev < remote.Revision {
			missing = append(missing, remote.ShipmentId)
		}
	}
	return missing, nil
}

func verifyChoice(ctx context.Context, c v1.LogisticsClient, raw []byte) error {
	var expected v1.DeliveryOption
	if proto.Unmarshal(raw, &expected) != nil || expected.OptionId == "" {
		return mismatch
	}
	stored, err := c.GetOptionSnapshot(ctx, &v1.OptionRequest{OptionId: expected.OptionId})
	if err != nil {
		return err
	}
	if !proto.Equal(stored, &expected) {
		return mismatch
	}
	return nil
}

func Recover(ctx context.Context, db *pgxpool.Pool, c v1.LogisticsClient, apply logisticsbus.Apply) error {
	all, err := c.GetPlanSnapshot(ctx, &v1.PlanRequest{}, grpc.WaitForReady(true))
	if err != nil {
		return err
	}
	plans := map[string]bool{}
	for _, p := range all.PlanIds {
		plans[p] = true
	}
	var ids []string
	if err := db.QueryRow(ctx, "select array(select id::text from fulfillment_plans)").Scan(&ids); err != nil {
		return err
	}
	// An order can be paid before quality control creates its fulfillment plan.
	rows, err := db.Query(ctx, `select o.id::text,o.delivery_snapshot from orders o join quotes q on o.quote_id=q.id
 where q.delivery_mode='logistics_v1' and o.state<>'cancelled'
 and not exists(select from fulfillment_plans f where f.order_id=o.id)`)
	if err != nil {
		return err
	}
	type choice struct {
		order    string
		snapshot []byte
	}
	choices, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (choice, error) {
		var x choice
		err := row.Scan(&x.order, &x.snapshot)
		return x, err
	})
	if err != nil {
		return err
	}
	var failures error
	for _, x := range choices {
		if err := verifyChoice(ctx, c, x.snapshot); err != nil {
			failures = errors.Join(failures, fmt.Errorf("order %s: %w", x.order, err))
		}
	}
	for _, id := range ids {
		delete(plans, id)
		if err := recoverPlan(ctx, db, c, id, apply); err != nil {
			failures = errors.Join(failures, fmt.Errorf("plan %s: %w", id, err))
		}
	}
	for id := range plans {
		failures = errors.Join(failures, fmt.Errorf("missing API plan %s: %w", id, mismatch))
	}
	return failures
}
func recoverPlan(ctx context.Context, db *pgxpool.Pool, c v1.LogisticsClient, id string, apply logisticsbus.Apply) error {
	snapshot, err := c.GetPlanSnapshot(ctx, &v1.PlanRequest{PlanId: id})
	if err != nil {
		return err
	}
	var order string
	var local map[string]int64
	if err := db.QueryRow(ctx, "select order_id,jsonb_object_agg(shipment_id,revision) from order_shipments where plan_id=$1 group by order_id", id).Scan(&order, &local); err != nil {
		return err
	}
	if snapshot.OrderId != order {
		return mismatch
	}
	if _, err := Compare(id, local, snapshot); err != nil {
		return err
	}
	// Replay only the saved business events. The broker may have expired its copies.
	for _, e := range snapshot.Events {
		if rev, ok := local[e.AggregateId]; !ok || e.OrderId != order {
			return mismatch
		} else if rev >= e.Revision {
			continue
		}
		if err := logisticsbus.Receive(ctx, db, e, apply); err != nil {
			return err
		}
	}
	for _, sh := range snapshot.Shipments {
		var match bool
		if err := db.QueryRow(ctx, "select state=$3 and revision=$4 from order_shipments where plan_id=$1 and shipment_id=$2", id, sh.ShipmentId, sh.State, sh.Revision).Scan(&match); err != nil {
			return err
		}
		if !match {
			return mismatch
		}
	}
	return nil
}
