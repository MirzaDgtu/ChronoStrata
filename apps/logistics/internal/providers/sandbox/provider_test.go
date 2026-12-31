package sandbox

import "testing"

func TestRejectUnsignedWebhook(t *testing.T) {
	if Verify("", "", nil) {
		t.Fatal("unsigned webhook")
	}
}
