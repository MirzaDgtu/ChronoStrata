package logistics

import (
	"context"
	"errors"
	"github.com/MirzaDgtu/ChronoStrata/internal/domain"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"maps"
)

type Plan map[string]int32
type Shipment struct {
	ID, State  string
	Quantities Plan
}

func CanComplete(plan Plan, shipments []Shipment) bool {
	if len(plan) == 0 {
		return false
	}
	seen := map[string]bool{}
	got := Plan{}
	for _, s := range shipments {
		if s.ID == "" || seen[s.ID] {
			return false
		}
		seen[s.ID] = true
		if s.State == "cancelled" {
			continue
		}
		if s.State != "delivered" || len(s.Quantities) == 0 {
			return false
		}
		for key, n := range s.Quantities {
			if n < 1 || n > plan[key]-got[key] {
				return false
			}
			got[key] += n
		}
	}
	return maps.Equal(plan, got)
}

func Project(ctx context.Context, tx pgx.Tx, e *v1.Event) (bool, error) {
	s := e.GetShipmentReady()
	if s == nil {
		s = e.GetShipmentDelivered()
	}
	if s == nil || uuid.Validate(e.OrderId) != nil || s.ShipmentId != e.AggregateId || uuid.Validate(s.PlanId) != nil {
		return false, nil
	}
	var state domain.State
	err := tx.QueryRow(ctx, "select state from orders where id=$1 for update", e.OrderId).Scan(&state)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	tag, err := tx.Exec(ctx, `update order_shipments set state=$4,revision=$5 where order_id=$1 and shipment_id=$2 and plan_id=$3 and revision<$5`, e.OrderId, s.ShipmentId, s.PlanId, s.State, e.Revision)
	if err != nil || tag.RowsAffected() != 1 || (e.GetShipmentDelivered() == nil && s.State != "cancelled") {
		return false, err
	}
	if state == domain.OrderCompleted {
		return false, nil
	}
	var expected Plan
	var shipments []Shipment
	if err := tx.QueryRow(ctx, `select p.expected,jsonb_agg(jsonb_build_object('ID',s.shipment_id,'State',s.state,'Quantities',s.quantities))
 from fulfillment_plans p join order_shipments s on s.plan_id=p.id where p.order_id=$1 and s.kind in ('outbound','replacement') group by p.id`, e.OrderId).Scan(&expected, &shipments); err != nil {
		return false, err
	}
	if !CanComplete(expected, shipments) {
		return false, nil
	}
	if err := domain.ValidateTransition(domain.KindOrder, domain.ActorSystem, state, domain.OrderCompleted, ""); err != nil {
		return false, err
	}
	tag, err = tx.Exec(ctx, `update orders set state='completed' where id=$1 and state='ready_to_ship' and not exists(select from order_shipments where order_id=$1 and state not in ('cancelled','delivered') and kind in ('outbound','replacement'))`, e.OrderId)
	return tag.RowsAffected() == 1, err
}
