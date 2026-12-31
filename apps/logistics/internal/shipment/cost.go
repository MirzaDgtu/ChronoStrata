package shipment

import (
	"context"
	"github.com/jackc/pgx/v5"
)

func RecordCost(ctx context.Context, tx pgx.Tx, id string, grams, cost int64) error {
	tag, err := tx.Exec(ctx, "update shipments set actual_grams=$2,actual_cost=$3 where id=$1 and actual_cost is null", id, grams, cost)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return conflict
	}
	return nil
}
