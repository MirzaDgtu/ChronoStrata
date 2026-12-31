package access

import (
	"os"
	"testing"
)

func deliveryOrder(t *testing.T, scenario string) {
	if os.Getenv("LOGISTICS_TARGET") == "" {
		t.Skip("requires make logistics-integration")
	}
	t.Setenv("DELIVERY_MODE", "logistics_v1")
	runOrder(t, scenario)
}
func TestDeliverySelection(t *testing.T) {
	for _, s := range []string{"delivery", "delivery-expired", "delivery-link", "delivery-tariff"} {
		t.Run(s, func(t *testing.T) { deliveryOrder(t, s) })
	}
}
func TestLatePaymentAfterExpiry(t *testing.T) { deliveryOrder(t, "delivery-late") }
