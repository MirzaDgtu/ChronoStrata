package main

import (
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/server"
	"log/slog"
	"os"
)

func main() {
	if err := server.Run(true); err != nil {
		slog.Error("logistics worker failed")
		os.Exit(1)
	}
}
