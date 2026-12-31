package shipment

import (
	"context"
	"crypto/rand"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/providers"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/providers/sandbox"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
	"time"
)

func TestAcceptedThenTimeout(t *testing.T) {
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
	provider := &sandbox.Provider{DB: db, LoseReply: true}
	id := rand.Text()
	req := providers.Dispatch{ShipmentID: id, Reference: id, Recipient: "sandbox-recipient-test"}
	if err := Dispatch(ctx, db, provider, req); err == nil {
		t.Fatal("expected lost response")
	}
	provider = &sandbox.Provider{DB: db, LookupUnavailable: true}
	if err := Dispatch(ctx, db, provider, req); err == nil {
		t.Fatal("expected unavailable lookup")
	}
	provider = &sandbox.Provider{DB: db}
	if err := Dispatch(ctx, db, provider, req); err != nil {
		t.Fatal(err)
	}
	if err := Dispatch(ctx, db, provider, req); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		id string
		ok bool
	}{{id, true}, {rand.Text(), false}} {
		ok, err := verifiedDispatch(ctx, db, tc.id)
		if err != nil || ok != tc.ok {
			t.Fatal("recovery", ok, err)
		}
	}
	var calls, labels int
	var external string
	if err := db.QueryRow(ctx, "select calls,external_id,(select count(*) from shipment_labels where shipment_id=$1) from sandbox_receipts where reference=$1", id).Scan(&calls, &external, &labels); err != nil || calls != 1 || labels != 1 || external == "" {
		t.Fatal(calls, labels, err)
	}
	var containsContact bool
	if err := db.QueryRow(ctx, "select exists(select from logistics_outbox where position('sandbox-recipient-test'::bytea in payload)>0)").Scan(&containsContact); err != nil || containsContact {
		t.Fatal("contact leaked", err)
	}
	for range 2 {
		if err := Webhook(ctx, db, id, "e", "delivered"); err != nil {
			t.Fatal(err)
		}
	}
	req.ShipmentID = rand.Text()
	req.Reference = req.ShipmentID
	provider.Reject = true
	if err := Dispatch(ctx, db, provider, req); err == nil {
		t.Fatal("expected refusal")
	}
}
func TestBackoffBounded(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	n := 0
	if err := RetryLookup(ctx, func() error { n++; return context.DeadlineExceeded }); err == nil || n != 3 {
		t.Fatal(n)
	}
}
