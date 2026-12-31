package access

import (
	"context"
	"fmt"
	"github.com/MirzaDgtu/ChronoStrata/internal/logisticsbus"
	"github.com/MirzaDgtu/ChronoStrata/internal/shop"
	"github.com/google/uuid"
	"os"
	"testing"
	"time"
)

func deliveryOrder(t *testing.T, scenario string) {
	if os.Getenv("LOGISTICS_TARGET") == "" {
		t.Skip("requires make logistics-integration")
	}
	t.Setenv("DELIVERY_MODE", "logistics_v1")
	runOrder(t, scenario)
}
func TestSplitReplacement(t *testing.T) { deliveryOrder(t, "delivery-split") }
func splitHandover(t *testing.T, s *Service, call requestFunc, guest, op, id, part string) {
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); logisticsbus.Run(ctx, s.db, shop.ApplyShipment) }()
	defer func() { cancel(); <-done }()
	read := func() map[string]any { return call("GET", "/orders/"+id, guest, "", "", 200) }
	wait := func(state string, quantity float64) string {
		until := time.Now().Add(30 * time.Second)
		for time.Now().Before(until) {
			for _, v := range read()["shipments"].([]any) {
				sh := v.(map[string]any)
				if sh["state"] == state && sh["quantities"].(map[string]any)[part] == quantity {
					return sh["shipmentId"].(string)
				}
			}
			time.Sleep(300 * time.Millisecond)
		}
		t.Fatal("missing", state, quantity)
		return ""
	}
	confirm := func(sh string) {
		call("POST", "/operator/shipments/"+sh+"/handover", op, uuid.NewString(), `{"revision":1}`, 202)
	}
	confirm(wait("ready_for_pickup", 2))
	wait("delivered", 2)
	if read()["state"] == "completed" {
		t.Fatal("partial delivery")
	}
	old := wait("ready_for_pickup", 1)
	call("POST", "/operator/shipments/"+old+"/claims", op, uuid.NewString(), fmt.Sprintf(`{"kind":"replacement","claimId":"%s","quantities":{"%s":1},"reason":"test"}`, uuid.NewString(), part), 202)
	wait("cancelled", 1)
	if read()["state"] == "completed" {
		t.Fatal("cancelled remainder")
	}
	confirm(wait("ready_for_pickup", 1))
	wait("delivered", 1)
	if read()["state"] != "completed" {
		t.Fatal("missing completion")
	}
}
func TestPickupHandover(t *testing.T) { deliveryOrder(t, "delivery-handover") }
func pickupHandover(t *testing.T, s *Service, call requestFunc, guest, op, id string) {
	start := func() func() {
		ctx, cancel := context.WithCancel(t.Context())
		done := make(chan struct{})
		go func() { defer close(done); logisticsbus.Run(ctx, s.db, shop.ApplyShipment) }()
		return func() { cancel(); <-done }
	}
	read := func() map[string]any { return call("GET", "/orders/"+id, guest, "", "", 200) }
	wait := func(state string) string {
		until := time.Now().Add(40 * time.Second)
		for time.Now().Before(until) {
			o := read()
			shipments, _ := o["shipments"].([]any)
			if len(shipments) == 1 {
				sh := shipments[0].(map[string]any)
				if sh["state"] == state {
					return sh["shipmentId"].(string)
				}
			}
			time.Sleep(400 * time.Millisecond)
		}
		t.Fatal("missing projection", state)
		return ""
	}
	if read()["fulfillmentState"] != "pending" {
		t.Fatal("expected pending while consumer down")
	}
	stop := start()
	shipment := wait("ready_for_pickup")
	stop()
	path := "/operator/shipments/" + shipment + "/handover"
	call("POST", path, guest, "guest", `{"revision":1}`, 403)
	for range 2 {
		call("POST", path, op, "confirm", `{"revision":1}`, 202)
	}
	if read()["state"] != "ready_to_ship" {
		t.Fatal("completed before confirmation event")
	}
	defer start()()
	wait("delivered")
	// Model loss of the RPC reply before the API could store its response.
	if _, err := s.db.Exec(t.Context(), "delete from idempotency_records where scope=$1", "/operator/shipments/{id}/handover:"+shipment); err != nil {
		t.Fatal(err)
	}
	call("POST", path, op, "confirm", `{"revision":1}`, 202)
	call("POST", path, op, "other", `{"revision":1}`, 409)
	o := read()
	if o["state"] != "completed" || o["trackingNumber"] != nil {
		t.Fatal("expected pickup without tracking")
	}
	var notices int
	if err := s.db.QueryRow(t.Context(), "select count(*) from notification_events where target_id=$1 and topic='delivered'", id).Scan(&notices); err != nil || notices != 1 {
		t.Fatal(notices, err)
	}
}
func TestDeliverySelection(t *testing.T) {
	for _, s := range []string{"delivery", "delivery-expired", "delivery-link", "delivery-tariff", "delivery-release", "delivery-courier", "delivery-loss", "delivery-packaging-loss"} {
		t.Run(s, func(t *testing.T) { deliveryOrder(t, s) })
	}
}
func TestLatePaymentAfterExpiry(t *testing.T) { deliveryOrder(t, "delivery-late") }
