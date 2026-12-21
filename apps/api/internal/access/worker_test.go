package access

import (
	"context"
	"os"
	"testing"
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
