package shipment

import (
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
)

func TestReplaceUndelivered(t *testing.T) {
	url := os.Getenv("TEST_LOGISTICS_DATABASE_URL")
	if url == "" {
		t.Skip("integration")
	}
	ctx := t.Context()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	_, err = tx.Exec(ctx, `insert into delivery_options values('swap','derbent-test','q',1,'','original',now());
 insert into shipments(id,order_id,plan_id,option_id,quantities,state) values('old','order','plan','swap','{"part":1}','ready_for_pickup')`)
	if err != nil {
		t.Fatal(err)
	}
	e := &v1.Event{OrderId: "order", AggregateId: "new", Revision: 1, Payload: &v1.Event_ClaimRequested{ClaimRequested: &v1.ClaimRequested{PlanId: "plan", ClaimId: "claim", OriginalShipmentId: "old", ShipmentId: "new", Kind: "replacement", Quantities: map[string]int32{"part": 1}}}}
	if err := Apply(ctx, tx, e); err != nil {
		t.Fatal(err)
	}
	var ok bool
	if err := tx.QueryRow(ctx, "select state='cancelled' from shipments where id='old'").Scan(&ok); err != nil || !ok {
		t.Fatal(err)
	}
}
func TestManualDelivery(t *testing.T) {
	if !canHandOver("dispatch_pending", true) || canHandOver("dispatch_pending", false) {
		t.Fatal("manual confirmation not isolated")
	}
}
