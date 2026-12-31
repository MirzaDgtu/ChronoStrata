package shipment

import (
	"context"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/logisticsbus"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5"
	"maps"
)

func claim(ctx context.Context, tx pgx.Tx, e *v1.Event, c *v1.ClaimRequested) error {
	if c.ShipmentId != e.AggregateId || c.ClaimId == "" || len(c.Quantities) == 0 || (c.Kind != "return" && c.Kind != "reprint" && c.Kind != "replacement") {
		return conflict
	}
	var original map[string]int32
	var option, state string
	err := tx.QueryRow(ctx, `select quantities,option_id,state from shipments where id=$1 and order_id=$2 and plan_id=$3 and kind in ('outbound','replacement') for update`, c.OriginalShipmentId, e.OrderId, c.PlanId).Scan(&original, &option, &state)
	if err != nil {
		return err
	}
	target := "ready_for_pickup"
	if c.Kind == "replacement" {
		if !maps.Equal(c.Quantities, original) {
			return conflict
		}
		if state == "delivered" {
			// A concurrent handover won the row lock. Cancel the requested replacement.
			target = "cancelled"
		} else {
			if state != "ready_for_pickup" && state != "ready_for_courier" {
				return conflict
			}
			target = state
			var revision int64
			if err := tx.QueryRow(ctx, "update shipments set state='cancelled',revision=revision+1 where id=$1 returning revision", c.OriginalShipmentId).Scan(&revision); err != nil {
				return err
			}
			cancelled := &v1.ShipmentStatus{ShipmentId: c.OriginalShipmentId, PlanId: c.PlanId, State: "cancelled"}
			if err := logisticsbus.Enqueue(ctx, tx, &v1.Event{OrderId: e.OrderId, AggregateId: c.OriginalShipmentId, Revision: revision, Payload: &v1.Event_ShipmentReady{ShipmentReady: cancelled}}); err != nil {
				return err
			}
		}
	} else if state != "delivered" {
		return conflict
	}
	for k, n := range c.Quantities {
		if n < 1 || n > original[k] {
			return conflict
		}
	}
	_, err = tx.Exec(ctx, `insert into shipments(id,order_id,plan_id,option_id,quantities,state,original_shipment_id,claim_id,kind)
 values($1,$2,$3,$4,$5,$9,$6,$7,$8)`, c.ShipmentId, e.OrderId, c.PlanId, option, c.Quantities, c.OriginalShipmentId, c.ClaimId, c.Kind, target)
	if err != nil {
		return err
	}
	s := &v1.ShipmentStatus{ShipmentId: c.ShipmentId, State: target, PlanId: c.PlanId}
	return logisticsbus.Enqueue(ctx, tx, &v1.Event{OrderId: e.OrderId, AggregateId: c.ShipmentId, Revision: 1, Payload: &v1.Event_ShipmentReady{ShipmentReady: s}})
}
