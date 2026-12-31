package shipment

import (
	"context"
	"crypto/rand"
	"errors"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc"
	"os"
	"testing"
)

type missing struct{ seen []string }

func (m *missing) GetDispatchDetails(_ context.Context, r *v1.DetailsRequest, _ ...grpc.CallOption) (*v1.DispatchDetails, error) {
	m.seen = append(m.seen, r.ShipmentId)
	return nil, errors.New("missing")
}
func TestContactsFailureDoesNotBlockOthers(t *testing.T) {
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
	id := rand.Text()
	_, err = db.Exec(ctx, "insert into delivery_options(id,origin_id,production_quote_id,revision,input,snapshot,valid_until) values($1,'derbent-test','q',1,'','',now())", id)
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"a", "b"} {
		if _, err := db.Exec(ctx, `insert into shipments(id,order_id,plan_id,option_id,quantities,state) values($1,'a','b',$2,'{}','dispatch_pending')`, id+key, id); err != nil {
			t.Fatal(err)
		}
	}
	defer db.Exec(ctx, "delete from shipments where option_id=$1", id)
	m := &missing{}
	for range 2 {
		if err := pollOne(ctx, db, nil, m); err == nil {
			t.Fatal("missing error")
		}
	}
	if len(m.seen) != 2 || m.seen[0] == m.seen[1] {
		t.Fatal(m.seen)
	}
}
