package shipment

import (
	"context"
	"errors"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/logisticsbus"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
	"maps"
)

var conflict = status.Error(codes.FailedPrecondition, "invalid shipment state")

func Apply(ctx context.Context, tx pgx.Tx, e *v1.Event) error {
	if c := e.GetClaimRequested(); c != nil {
		return claim(ctx, tx, e, c)
	}
	p := e.GetFulfillmentRequested()
	if p == nil || p.PlanId != e.AggregateId || len(p.Allocations) == 0 {
		return conflict
	}
	var data, snapshot []byte
	if err := tx.QueryRow(ctx, "select input,snapshot from delivery_options where id=$1", p.OptionId).Scan(&data, &snapshot); err != nil {
		return err
	}
	var option v1.DeliveryOption
	if proto.Unmarshal(snapshot, &option) != nil || !matches(&option, p) {
		return conflict
	}
	var input v1.QuoteRequest
	if err := proto.Unmarshal(data, &input); err != nil {
		return err
	}
	expected := map[string]int32{}
	for _, part := range input.Items {
		expected[part.PartId] = part.Quantity
	}
	total := map[string]int32{}
	for _, a := range p.Allocations {
		if a.ShipmentId == "" || len(a.Quantities) == 0 {
			return conflict
		}
		for key, n := range a.Quantities {
			if n <= 0 || n > expected[key]-total[key] {
				return conflict
			}
			total[key] += n
		}
	}
	if !maps.Equal(total, expected) {
		return conflict
	}
	state := "ready_for_pickup"
	if input.Method == "sandbox" {
		state = "dispatch_pending"
	}
	if input.Method == "courier" {
		state = "ready_for_courier"
	}
	for _, a := range p.Allocations {
		_, err := tx.Exec(ctx, `insert into shipments(id,order_id,plan_id,option_id,quantities,state)
 values($1,$2,$3,$4,$5,$6)`, a.ShipmentId, e.OrderId, p.PlanId, p.OptionId, a.Quantities, state)
		if err != nil {
			return err
		}
		ready := &v1.ShipmentStatus{ShipmentId: a.ShipmentId, PlanId: p.PlanId, State: state}
		if err := logisticsbus.Enqueue(ctx, tx, &v1.Event{OrderId: e.OrderId, AggregateId: a.ShipmentId, Revision: 1, Payload: &v1.Event_ShipmentReady{ShipmentReady: ready}}); err != nil {
			return err
		}
	}
	return nil
}
func canHandOver(state string, manual bool) bool {
	return state == "ready_for_pickup" || state == "ready_for_courier" || state == "dispatch_pending" && manual
}
func Confirm(ctx context.Context, db *pgxpool.Pool, in *v1.HandoverRequest) (*v1.Shipment, error) {
	if in.GetActorId() == "" || in.RequestId == "" || in.ShipmentId == "" || in.Revision < 1 {
		return nil, status.Error(codes.InvalidArgument, "missing confirmation details")
	}
	out := &v1.Shipment{ShipmentId: in.ShipmentId}
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var order, plan, actor, key string
		err := tx.QueryRow(ctx, `select order_id,plan_id,state,revision,coalesce(actor_id,''),coalesce(request_id,'') from shipments where id=$1 for update`, in.ShipmentId).Scan(&order, &plan, &out.State, &out.Revision, &actor, &key)
		if errors.Is(err, pgx.ErrNoRows) {
			return conflict
		}
		if err != nil {
			return err
		}
		if actor == in.ActorId && key == in.RequestId && out.Revision-1 == in.Revision {
			return nil
		}
		var manual bool
		if out.State == "dispatch_pending" {
			if err := tx.QueryRow(ctx, "select exists(select from manual_dispatch where shipment_id=$1)", in.ShipmentId).Scan(&manual); err != nil {
				return err
			}
		}
		if !canHandOver(out.State, manual) || out.Revision != in.Revision {
			return conflict
		}
		out.State = "delivered"
		out.Revision++
		if _, err := tx.Exec(ctx, "update shipments set state='delivered',revision=revision+1,actor_id=$2,request_id=$3,delivered_at=now() where id=$1", in.ShipmentId, in.ActorId, in.RequestId); err != nil {
			return err
		}
		delivered := &v1.ShipmentStatus{ShipmentId: in.ShipmentId, PlanId: plan, State: out.State}
		return logisticsbus.Enqueue(ctx, tx, &v1.Event{OrderId: order, AggregateId: in.ShipmentId, Revision: out.Revision, Payload: &v1.Event_ShipmentDelivered{ShipmentDelivered: delivered}})
	})
	if err != nil && !errors.Is(err, conflict) {
		return nil, status.Error(codes.Unavailable, "handover unavailable")
	}
	return out, err
}
