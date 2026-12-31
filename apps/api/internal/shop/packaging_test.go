package shop

import "testing"

func TestPickupCoversPackaging(t *testing.T) {
	rates := tariff{Currency: "RUB", PricePerKilogram: 10000, Packaging: 30000}
	p := plan{Materials: map[string]int64{"test": 1000}}
	for _, tc := range []struct {
		method string
		want   int64
	}{{"pickup", 30010}, {"courier", 10}, {"sandbox", 10}} {
		b, err := productionCosts(p, rates, tc.method)
		if err != nil || int64(b.PartyPrice) != tc.want {
			t.Fatalf("%s: %#v %v", tc.method, b, err)
		}
	}
}
