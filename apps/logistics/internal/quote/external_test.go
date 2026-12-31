package quote

import (
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
	"time"
)

func TestExternalRequiresWorker(t *testing.T) {
	url := os.Getenv("TEST_LOGISTICS_DATABASE_URL")
	if url == "" {
		t.Skip("integration")
	}
	t.Setenv("LOGISTICS_SANDBOX", "1")
	db, err := pgxpool.New(t.Context(), url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	_, _, err = (&Service{DB: db}).rate(t.Context(), &v1.QuoteRequest{OriginId: "derbent-test", Destination: "test/1", ProductionQuoteId: "q", Method: "sandbox", Revision: 1, ReadyAt: 1, Items: []*v1.Item{{PartId: "p", Quantity: 1, Grams: 1, X: 1, Y: 1, Z: 1}}}, time.Now())
	if err == nil {
		t.Fatal("inactive channel offered")
	}
}
