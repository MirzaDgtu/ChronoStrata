package access

import (
	"archive/zip"
	"bytes"
	"io"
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

func checkPaintArchive(t *testing.T, data []byte) {
	t.Helper()
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	f, err := z.Open("3D/3dmodel.model")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	model, err := io.ReadAll(f)
	if err != nil || bytes.Count(model, []byte(`p1="1"`)) != 2 || bytes.Count(model, []byte("<vertex ")) != 4 || !bytes.Contains(model, []byte("blue")) {
		t.Fatal("bad 3MF", err, string(model))
	}
}
