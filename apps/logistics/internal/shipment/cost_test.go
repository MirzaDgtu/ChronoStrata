package shipment

import (
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
)

func TestActualCostDoesNotRepricePaidOrder(t *testing.T) {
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
	_, err = tx.Exec(ctx, `insert into delivery_options values('cost','derbent-test','q',1,'','original',now());
 insert into shipments(id,order_id,plan_id,option_id,quantities,state) values('cost','o','p','cost','{}','delivered')`)
	if err != nil {
		t.Fatal(err)
	}
	if err := RecordCost(ctx, tx, "cost", 515, 32000); err != nil {
		t.Fatal(err)
	}
	var same bool
	if err := tx.QueryRow(ctx, "select snapshot='original' and actual_cost=32000 and actual_grams=515 from delivery_options d join shipments s on d.id=s.option_id where s.id='cost'").Scan(&same); err != nil || !same {
		t.Fatal(err)
	}
}
