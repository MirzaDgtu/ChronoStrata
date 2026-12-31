package tariff

import (
	"testing"
	"time"
)

func TestWeightBoundary(t *testing.T) {
	in := RateInput{Grams: 490, MaxGrams: 515}
	b, err := Price(in, []Rule{{Version: "low", Limit: 500, Fixed: 25000}, {Version: "high", Floor: 501, Limit: 1000, Fixed: 32000}})
	if err != nil || b.Customer != 32000 {
		t.Fatal(b, err)
	}
}
func TestRulePriority(t *testing.T) {
	now := time.Now()
	in := RateInput{At: now, Grams: 1, MaxGrams: 1, Packaging: 500}
	r := Rule{Version: "r", Priority: 2, Fixed: 10000, MarkupBPS: 1000, Subsidy: 500, Cap: 200}
	b, err := Price(in, []Rule{{Version: "old", Until: now, Priority: 10, Fixed: 1}, {Version: "fallback", Fixed: 20}, r})
	if err != nil || b.Customer != 11300 || b.Version != "r" {
		t.Fatal(b, err)
	}
	if _, err := Price(in, []Rule{r, r}); err == nil {
		t.Fatal("ambiguous")
	}
	r.Fixed = -1
	if _, err := Price(in, []Rule{r}); err == nil {
		t.Fatal("negative")
	}
}
