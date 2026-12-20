package config

import (
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"
)

const LocalDatabaseURL = "postgres://chronostrata:chronostrata@localhost:5432/chronostrata?sslmode=disable"

type Config struct {
	HTTPAddr          string
	DatabaseURL       string
	ReadHeaderTimeout time.Duration
	ReadTimeout       time.Duration
	WriteTimeout      time.Duration
	IdleTimeout       time.Duration
	ShutdownTimeout   time.Duration
}

func Load(lookup func(string) (string, bool)) (Config, error) {
	get := func(key, fallback string) string {
		if v, ok := lookup(key); ok && v != "" {
			return v
		}
		return fallback
	}
	c := Config{
		HTTPAddr:    get("HTTP_ADDR", ":8080"),
		DatabaseURL: get("DATABASE_URL", LocalDatabaseURL),
	}
	host, port, err := net.SplitHostPort(c.HTTPAddr)
	n, parseErr := strconv.ParseUint(port, 10, 16)
	if err != nil || parseErr != nil || n == 0 || strings.ContainsAny(host, " /\t\r\n") {
		return Config{}, fmt.Errorf("HTTP_ADDR must be host:port with port 1-65535")
	}
	for _, opt := range []struct {
		key, fallback string
		dst           *time.Duration
	}{
		{"HTTP_READ_HEADER_TIMEOUT", "5s", &c.ReadHeaderTimeout},
		{"HTTP_READ_TIMEOUT", "15s", &c.ReadTimeout},
		{"HTTP_WRITE_TIMEOUT", "30s", &c.WriteTimeout},
		{"HTTP_IDLE_TIMEOUT", "60s", &c.IdleTimeout},
		{"HTTP_SHUTDOWN_TIMEOUT", "10s", &c.ShutdownTimeout},
	} {
		d, err := time.ParseDuration(get(opt.key, opt.fallback))
		if err != nil || d <= 0 {
			return Config{}, fmt.Errorf("%s must be a positive duration", opt.key)
		}
		*opt.dst = d
	}
	return c, nil
}
