package access

import (
	"slices"
	"testing"
)

func TestResizePartAppliesEachPrintDimension(t *testing.T) {
	vertices := []float64{-12, 1000, 5, -10, 1000, 9, -11, 1008, 7}
	if !resizePart(vertices, [3]float64{2, 8, 4}, []float64{10, 4, 12}) {
		t.Fatal("valid print dimensions rejected")
	}
	if !slices.Equal(vertices, []float64{0, 0, 0, 10, 0, 12, 5, 4, 6}) {
		t.Fatalf("unexpected scaled vertices %v", vertices)
	}
}
