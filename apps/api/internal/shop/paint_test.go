package shop

import (
	"testing"

	"github.com/MirzaDgtu/ChronoStrata/internal/geometry"
	"github.com/google/uuid"
)

func TestPaintedPart(t *testing.T) {
	a, b := uuid.NewString(), uuid.NewString()
	item := part{ID: "body", Quantity: 2, Spool: a, Paint: &geometry.Paint{Spools: []string{b}, Faces: []byte{0, 1, 1, 1}}}
	run := func() (plan, error) {
		return layout(quoteRequest{Parts: []part{item}}, []geometry.Part{{ID: "body", Count: 12, Size: [3]float64{10, 10, 10}}}, [3]int{100, 100, 100})
	}
	p, err := run()
	if err != nil || p.Materials[a] != 156 || p.Materials[b] != 466 || len(p.Beds) != 1 || p.Beds[0].Paint != nil {
		t.Fatalf("painted layout: %+v %v", p, err)
	}
	for _, paint := range []geometry.Paint{
		{Spools: []string{b}, Faces: []byte{0, 1}},
		{Spools: []string{b}, Faces: []byte{0, 1, 2, 1}},
		{Spools: []string{a}, Faces: []byte{0, 1, 1, 1}},
		{Spools: []string{b, b}, Faces: []byte{0, 1, 2, 1}},
		{Spools: []string{b, uuid.NewString(), uuid.NewString(), uuid.NewString()}, Faces: []byte{1, 2, 3, 4}},
	} {
		item.Paint = &paint
		if _, err := run(); err == nil {
			t.Fatal("accepted invalid paint")
		}
	}
}
