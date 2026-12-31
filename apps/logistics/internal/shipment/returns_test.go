package shipment

import (
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
)

func TestReturnDoesNotRefund(t *testing.T) {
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
	_, err = tx.Exec(ctx, `insert into delivery_options values('return','derbent-test','q',1,'','original',now());
 insert into shipments(id,order_id,plan_id,option_id,quantities,state) values('old','order','plan','return','{"part":3}','delivered')`)
	if err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"return", "reprint"} {
		e := &v1.Event{OrderId: "order", AggregateId: kind, Revision: 1, Payload: &v1.Event_ClaimRequested{ClaimRequested: &v1.ClaimRequested{PlanId: "plan", ClaimId: "claim", OriginalShipmentId: "old", ShipmentId: kind, Kind: kind, Quantities: map[string]int32{"part": 1}}}}
		if err := Apply(ctx, tx, e); err != nil {
			t.Fatal(err)
		}
	}
	var n int
	err = tx.QueryRow(ctx, "select count(*) from shipments where original_shipment_id='old' and claim_id='claim'").Scan(&n)
	if err != nil || n != 2 {
		t.Fatal(n, err)
	}
	var changed bool
	if err := tx.QueryRow(ctx, "select state<>'delivered' or quantities<>'{\"part\":3}' from shipments where id='old'").Scan(&changed); err != nil || changed {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, "select count(*) from logistics_outbox where order_id='order'").Scan(&n); err != nil || n != 2 {
		t.Fatal("unexpected side effects", n, err)
	}
}
