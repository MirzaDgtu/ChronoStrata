package main

import (
	"encoding/json"
	"io"
	"os"
	"runtime/debug"

	"github.com/MirzaDgtu/ChronoStrata/internal/geometry"
)

func main() {
	// Leave headroom for contiguous buffers below the 256 MiB WASI ceiling.
	debug.SetMemoryLimit(160 << 20)
	data, err := io.ReadAll(io.LimitReader(os.Stdin, (128<<20)+1))
	if err != nil || len(data) > 128<<20 {
		os.Exit(2)
	}
	model, err := geometry.Parse(data)
	if err == geometry.ErrBinaryFaceLimit {
		os.Exit(3)
	}
	if err != nil {
		os.Exit(2)
	}
	if json.NewEncoder(os.Stdout).Encode(model) != nil {
		os.Exit(1)
	}
}
