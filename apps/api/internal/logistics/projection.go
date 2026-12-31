package logistics

import (
	"context"
	"errors"
	"github.com/MirzaDgtu/ChronoStrata/internal/domain"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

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
	if err != nil || tag.RowsAffected() != 1 || e.GetShipmentDelivered() == nil {
		return false, err
	}
	if err := domain.ValidateTransition(domain.KindOrder, domain.ActorSystem, state, domain.OrderCompleted, ""); err != nil {
		return false, err
	}
	tag, err = tx.Exec(ctx, `update orders set state='completed' where id=$1 and state='ready_to_ship' and not exists(select from order_shipments where order_id=$1 and state<>'delivered')`, e.OrderId)
	return tag.RowsAffected() == 1, err
}
