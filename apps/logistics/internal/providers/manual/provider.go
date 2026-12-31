package manual

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"strings"
)

type Provider struct{}
type Entry struct {
	ID, Actor, Track string
	Rate             int64
}

func (e Entry) Valid() bool {
	return strings.TrimSpace(e.ID) != "" && strings.TrimSpace(e.Actor) != "" && strings.TrimSpace(e.Track) != "" && e.Rate >= 0
}
func (Provider) Record(ctx context.Context, tx pgx.Tx, e Entry) error {
	if !e.Valid() {
		return errors.New("unverified manual dispatch")
	}
	tag, err := tx.Exec(ctx, `insert into manual_dispatch(shipment_id,actor,tracking,verified_rate)
 select id,$2,$3,$4 from shipments where id=$1 and state='dispatch_pending' and not exists
 (select from dispatch_attempts where shipment_id=$1)`, e.ID, e.Actor, e.Track, e.Rate)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return errors.New("shipment unavailable for manual dispatch")
	}
	_, err = tx.Exec(ctx, "insert into dispatch_attempts(shipment_id,reference,state,external_id) values($1,$1,'manual',$2)", e.ID, e.Track)
	return err
}
