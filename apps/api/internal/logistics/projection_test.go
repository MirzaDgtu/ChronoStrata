package logistics

import "testing"

func TestPartialDelivery(t *testing.T) {
	p := Plan{"gear": 3}
	first := Shipment{ID: "a", State: "delivered", Quantities: Plan{"gear": 2}}
	second := Shipment{ID: "b", State: "cancelled", Quantities: Plan{"gear": 1}}
	replacement := Shipment{ID: "c", State: "delivered", Quantities: Plan{"gear": 1}}
	for _, list := range [][]Shipment{{first}, {first, first}, {first, second}, {first, second, first}, {first, replacement, replacement}} {
		if CanComplete(p, list) {
			t.Fatalf("premature completion %+v", list)
		}
	}
	if !CanComplete(p, []Shipment{first, second, replacement}) {
		t.Fatal("complete replacement rejected")
	}
}
