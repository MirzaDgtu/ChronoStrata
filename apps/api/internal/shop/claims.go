package shop

import (
	"github.com/MirzaDgtu/ChronoStrata/internal/logisticsbus"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/google/uuid"
	"maps"
)

func claimShipment(r *request) (any, error) {
	in, err := parse[struct {
		ClaimID, Kind, Reason string
		Quantities            map[string]int32
	}](r)
	if err != nil || uuid.Validate(in.ClaimID) != nil || r.reason == "" || len(in.Quantities) == 0 || in.Kind != "return" && in.Kind != "reprint" && in.Kind != "replacement" {
		return nil, invalid
	}
	var order, plan string
	var original map[string]int32
	err = r.row(`select s.order_id,s.plan_id,s.quantities from order_shipments s join orders o on o.id=s.order_id where s.shipment_id=$1
 and s.kind in ('outbound','replacement') and (($2 and o.state='ready_to_ship' and s.state in ('ready_for_pickup','ready_for_courier'))
 or (not $2 and o.state='completed' and s.state='delivered')) for update of s`, r.id, in.Kind == "replacement").Scan(&order, &plan, &original)
	if err != nil {
		return nil, err
	}
	if in.Kind == "replacement" && !maps.Equal(in.Quantities, original) {
		return nil, conflict
	}
	for key, n := range in.Quantities {
		if n <= 0 || n > original[key] {
			return nil, conflict
		}
		var taken int64
		if err := r.row("select coalesce(sum((quantities->>$1)::bigint),0) from order_shipments where original_shipment_id=$2 and kind=$3", key, r.id, in.Kind).Scan(&taken); err != nil {
			return nil, err
		}
		if taken+int64(n) > int64(original[key]) {
			return nil, conflict
		}
	}
	id := uuid.NewString()
	if err := r.exec(`insert into order_shipments(order_id,shipment_id,plan_id,quantities,original_shipment_id,claim_id,kind)
 values($1,$2,$3,$4,$5,$6,$7)`, order, id, plan, in.Quantities, r.id, in.ClaimID, in.Kind); err != nil {
		return nil, err
	}
	c := &v1.ClaimRequested{PlanId: plan, ShipmentId: id, OriginalShipmentId: r.id, ClaimId: in.ClaimID, Kind: in.Kind, Quantities: in.Quantities}
	return object{"id": id, "state": "pending"}, logisticsbus.Enqueue(r.ctx, r.tx, &v1.Event{OrderId: order, AggregateId: id, Revision: 1, Payload: &v1.Event_ClaimRequested{ClaimRequested: c}})
}
