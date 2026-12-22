package shop

import (
	"testing"

	"github.com/MirzaDgtu/ChronoStrata/internal/geometry"
	"github.com/google/uuid"
)

func TestLayoutUsesPrintDimensions(t *testing.T) {
	source := []geometry.Part{{ID: "gear", Size: [3]float64{80, 80, 20}}}
	input := quoteRequest{Parts: []part{{ID: "gear", Quantity: 2, Spool: uuid.NewString()}}}
	bed := [3]int{100, 100, 100}
	original, err := layout(input, source, bed)
	if err != nil || len(original.Beds) != 2 {
		t.Fatalf("original layout: %+v, %v", original, err)
	}
	input.Parts[0].Size = []float64{40, 40, 10}
	scaled, err := layout(input, source, bed)
	if err != nil || len(scaled.Beds) != 1 || scaled.PerPiece["gear"] != 4960 || scaled.Seconds >= original.Seconds {
		t.Fatalf("scaled layout: %+v, %v", scaled, err)
	}
	input.Parts[0].Size = []float64{40, 40, 101}
	if _, err := layout(input, source, bed); err != conflict {
		t.Fatalf("oversized part: %v", err)
	}
	for _, size := range [][]float64{{}, {1, 2}, {1, 2, 3, 4}, {0, 1, 1}, {1, -1, 1}, {1, 1, 1e7}} {
		input.Parts[0].Size = size
		if _, err := layout(input, source, bed); err != invalid {
			t.Errorf("size %v: %v", size, err)
		}
	}
}
