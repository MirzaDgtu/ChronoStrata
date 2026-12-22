package access

import (
	"context"
	"encoding/binary"
	"math"
	"os"
	"testing"

	"github.com/MirzaDgtu/ChronoStrata/internal/geometry"
)

func TestSandbox(t *testing.T) {
	path := "../../bin/geometry.wasm"
	if _, err := os.Stat(path); os.IsNotExist(err) {
		t.Skip("run make geometry")
	}
	box, err := openSandbox(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer box.runtime.Close(t.Context())
	data := []byte("solid part\nfacet normal 1 0 0\nouter loop\nvertex 0 0 0\nvertex 30 0 0\nvertex 0 30 4\nendloop\nendfacet\nendsolid")
	m, err := box.inspect(t.Context(), data)
	if err != nil || len(m.Parts) != 1 || m.Parts[0].Size[0] != 30 {
		t.Fatalf("sandbox: %v", err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := box.inspect(ctx, data); err == nil {
		t.Fatal("ignored timeout")
	}
	if _, err := box.inspect(t.Context(), []byte("invalid")); err == nil {
		t.Fatal("accepted invalid model")
	}
}

func TestSandboxDetailedBinarySTL(t *testing.T) {
	path := "../../bin/geometry.wasm"
	if _, err := os.Stat(path); os.IsNotExist(err) {
		t.Skip("run make geometry")
	}
	box, err := openSandbox(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer box.runtime.Close(t.Context())
	const faces = 500_000
	data := make([]byte, 84+50*(faces+1))
	binary.LittleEndian.PutUint32(data[80:], faces)
	for i := range faces {
		for j, x := range []float32{1, 0, 0, 0, 2, 0, 0, 0, float32(i+1) / 5000} {
			binary.LittleEndian.PutUint32(data[96+i*50+j*4:], math.Float32bits(x))
		}
	}
	m, err := box.inspect(t.Context(), data[:len(data)-50])
	if err != nil {
		t.Fatal(err)
	}
	if len(m.Parts) != 1 || m.Parts[0].Count != 3*faces || m.Parts[0].Size != [3]float64{1, 2, 100} || len(m.Views) != 3 {
		t.Fatal("incomplete mesh")
	}
	if len(m.PositionsF32) != 36*faces || m.UnpackPositions() != nil || len(m.Positions) != faces*9 || m.Positions[faces*9-1] != 100 {
		t.Fatal("lost export coordinates")
	}
	binary.LittleEndian.PutUint32(data[80:], faces+1)
	if _, err = box.inspect(t.Context(), data); err != geometry.ErrBinaryFaceLimit {
		t.Fatal("accepted oversized mesh")
	}
}
