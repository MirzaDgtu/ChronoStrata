package packaging

import "testing"

func TestNoFit(t *testing.T) {
	item := Item{Size: Size{50, 25, 25}, Quantity: 1, Grams: 10, MaxGrams: 11, Clearance: 2}
	b := Box{ID: "x", Inside: Size{30, 54, 30}, Outside: Size{34, 58, 34}, Grams: 40}
	if _, err := Plan([]Item{item}, []Box{b}); err == nil {
		t.Fatal("forbidden rotation")
	}
	item.Rotate = true
	if _, err := Plan([]Item{item}, []Box{b}); err != nil {
		t.Fatal(err)
	}
	item.Clearance = 3
	if _, err := Plan([]Item{item}, []Box{b}); err == nil {
		t.Fatal("missing clearance")
	}
	item.Clearance = 0
	item.Grams = 0
	if _, err := Plan([]Item{item}, []Box{b}); err == nil {
		t.Fatal("unknown weight")
	}
}
func TestIncompatible(t *testing.T) {
	a := Item{Size: Size{5, 5, 5}, Grams: 10, MaxGrams: 11, Quantity: 2, Fragile: true}
	b := Box{ID: "x", Inside: Size{20, 20, 20}, Outside: Size{24, 24, 24}, Grams: 12}
	p, err := Plan([]Item{a}, []Box{b})
	if err != nil || len(p.Parcels) != 2 {
		t.Fatal(p, err)
	}
}
