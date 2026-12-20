package config

import (
	"testing"
	"time"
)

func TestLoad(t *testing.T) {
	env := map[string]string{}
	lookup := func(k string) (string, bool) { v, ok := env[k]; return v, ok }
	got, err := Load(lookup)
	want := Config{":8080", "postgres://chronostrata:chronostrata@localhost:5432/chronostrata?sslmode=disable", 5 * time.Second, 15 * time.Second, 30 * time.Second, time.Minute, 10 * time.Second}
	if err != nil || got != want {
		t.Fatalf("defaults = %+v, %v", got, err)
	}
	env = map[string]string{"HTTP_ADDR": "[::1]:9000", "DATABASE_URL": "postgres://db/test", "HTTP_READ_HEADER_TIMEOUT": "1s", "HTTP_READ_TIMEOUT": "2s", "HTTP_WRITE_TIMEOUT": "3s", "HTTP_IDLE_TIMEOUT": "4s", "HTTP_SHUTDOWN_TIMEOUT": "5s"}
	got, err = Load(lookup)
	want = Config{"[::1]:9000", "postgres://db/test", time.Second, 2 * time.Second, 3 * time.Second, 4 * time.Second, 5 * time.Second}
	if err != nil || got != want {
		t.Fatalf("overrides = %+v, %v", got, err)
	}
	for _, addr := range []string{"localhost", ":bad", ":65536", "bad host:80"} {
		env["HTTP_ADDR"] = addr
		if _, err := Load(lookup); err == nil {
			t.Errorf("accepted %q", addr)
		}
	}
	for _, v := range []string{"bad", "0s", "-1s"} {
		env = map[string]string{"HTTP_IDLE_TIMEOUT": v}
		if _, err := Load(lookup); err == nil {
			t.Errorf("accepted %q", v)
		}
	}
}
