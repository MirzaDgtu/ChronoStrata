package server

import "testing"

func TestConfiguration(t *testing.T) {
	t.Setenv("LOGISTICS_TOKEN", "")
	if configured(true) || configured(false) {
		t.Fatal("missing token accepted")
	}
}
