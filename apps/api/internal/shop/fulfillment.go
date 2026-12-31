package shop

import (
	"context"
	"github.com/MirzaDgtu/ChronoStrata/internal/logistics"
	"github.com/MirzaDgtu/ChronoStrata/internal/logisticsbus"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/proto"
)

func requestFulfillment(r *request, o order) error {
	q, err := loadQuote(r, o.Quote)
	if err != nil {
		return err
	}
	if q.Mode != logisticsMode {
		return nil
	}
	if o.PaymentState != "succeeded" || q.OptionID == "" {
		return conflict
	}
	quantities := map[string]int32{}
	for _, p := range q.Input.Parts {
		quantities[p.ID] = int32(p.Quantity)
	}
	id := uuid.NewString()
	var snapshot []byte
	if err := r.row("select delivery_snapshot from orders where id=$1", o.ID).Scan(&snapshot); err != nil {
		return err
	}
	var option v1.DeliveryOption
	if proto.Unmarshal(snapshot, &option) != nil {
		return conflict
	}
	if len(option.Parts) == 0 {
		option.Parts = []*v1.OptionPart{{Quantities: quantities}}
	}
	p := &v1.FulfillmentRequested{PlanId: id, OptionId: q.OptionID}
	if err := r.exec("insert into fulfillment_plans(id,order_id,expected) values($1,$2,$3)", id, o.ID, quantities); err != nil {
		return err
	}
	for _, part := range option.Parts {
		a := &v1.Allocation{ShipmentId: uuid.NewString(), Quantities: part.Quantities}
		p.Allocations = append(p.Allocations, a)
		if err := r.exec("insert into order_shipments(order_id,shipment_id,plan_id,quantities) values($1,$2,$3,$4)", o.ID, a.ShipmentId, id, a.Quantities); err != nil {
			return err
		}
	}
	return logisticsbus.Enqueue(r.ctx, r.tx, &v1.Event{OrderId: o.ID, AggregateId: id, Revision: 1, Payload: &v1.Event_FulfillmentRequested{FulfillmentRequested: p}})
}

func ApplyShipment(ctx context.Context, tx pgx.Tx, e *v1.Event) error {
	complete, err := logistics.Project(ctx, tx, e)
	if err != nil || !complete {
		return err
	}
	r := &request{ctx: ctx, tx: tx}
	o, err := loadOrder(r, e.OrderId)
	if err != nil {
		return err
	}
	return notify(r, "delivered", o.Email, object{"orderId": o.ID})
}

func handover(r *request) (any, error) {
	in, err := parse[struct{ Revision int64 }](r)
	if err != nil || in.Revision <= 0 {
		return nil, invalid
	}
	var state string
	var revision int64
	err = r.row(`select s.state,s.revision from order_shipments s join orders o on o.id=s.order_id
 join payments p on p.order_id=o.id where s.shipment_id=$1 and p.state='succeeded' and o.state in ('ready_to_ship','completed')`, r.id).Scan(&state, &revision)
	if err != nil {
		return nil, err
	}
	if !r.delivery.confirmed {
		ready := (state == "ready_for_pickup" || state == "ready_for_courier" || state == "dispatch_pending") && revision == in.Revision
		replay := state == "delivered" && revision-1 == in.Revision
		if !ready && !replay {
			return nil, conflict
		}
		r.delivery.handover = &v1.HandoverRequest{ShipmentId: r.id, ActorId: r.user, RequestId: hash([]byte(r.id + r.key)), Revision: in.Revision}
		return nil, needRPC
	}
	return object{"id": r.id, "state": "pending_confirmation"}, nil
}
