package quote

import (
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"testing"
	"time"
)

func TestSplitOffer(t *testing.T) {
	req := &v1.QuoteRequest{OriginId: "derbent-test", ProductionQuoteId: "q", Revision: 1, Method: "pickup", ReadyAt: 100, Split: true, Items: []*v1.Item{{PartId: "gear", Quantity: 3, X: 2, Y: 2, Z: 2}}}
	t.Setenv("LOGISTICS_SPLIT", "1")
	o, _, err := (&Service{}).calculate(t.Context(), req, time.Now())
	if err != nil || len(o.Parts) != 2 || o.Parts[0].Quantities["gear"] != 2 || o.Parts[1].Quantities["gear"] != 1 {
		t.Fatal(o, err)
	}
	req.Items[0].Quantity = 1
	req.Items = append(req.Items, &v1.Item{PartId: "other", Quantity: 1, X: 2, Y: 2, Z: 2})
	if _, _, err := (&Service{}).calculate(t.Context(), req, time.Now()); err != nil {
		t.Fatal("two single items", err)
	}
}
