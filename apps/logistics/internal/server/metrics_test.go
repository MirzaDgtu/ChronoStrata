package server

import (
	"strings"
	"testing"
)

func TestOperationalMetrics(t *testing.T) {
	text := metrics(42, 17, 2, 4)
	for _, key := range []string{"logistics_outbox_oldest_seconds 42", "logistics_consumer_delay_seconds 17", "logistics_rate_errors_total 2", "logistics_manual_review 4"} {
		if !strings.Contains(text, key) {
			t.Fatal(key)
		}
	}
}
