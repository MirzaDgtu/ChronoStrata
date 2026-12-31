package main

import (
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/server"
	"log/slog"
	"os"
)

func main() {
	if err := server.Run(false); err != nil {
		slog.Error("logistics api failed")
		os.Exit(1)
	}
}
