package quote

import (
	"context"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"strings"
	"testing"
	"time"
)

func TestPickupQuote(t *testing.T) {
	now := time.Unix(1700000000, 0)
	req := &v1.QuoteRequest{OriginId: "derbent-test", ProductionQuoteId: "v1", Revision: 1, ReadyAt: now.Unix(), Method: "pickup", Items: []*v1.Item{{PartId: "p", Quantity: 1, X: 1, Y: 1, Z: 1}}}
	o, err := offer(req, now)
	if err != nil || o.CustomerAmount != 0 || o.Method != "pickup" || o.Currency != "RUB" || o.OptionId == "" {
		t.Fatalf("%v %v", o, err)
	}
}
func TestChangedPickupRate(t *testing.T) {
	o := &v1.DeliveryOption{ValidUntil: 12, Method: "pickup", TariffVersion: "old"}
	if valid(o, time.Unix(10, 0)) {
		t.Fatal("stale tariff accepted")
	}
}
func TestExpiredOption(t *testing.T) {
	if valid(&v1.DeliveryOption{ValidUntil: 12, TariffVersion: pickupTariff}, time.Unix(12, 0)) {
		t.Fatal("expired option accepted")
	}
}
func TestMissingCredentials(t *testing.T) {
	_, err := Authorize(strings.Repeat("x", 32))(context.Background(), nil, &grpc.UnaryServerInfo{FullMethod: v1.Logistics_Quote_FullMethodName}, nil)
	if status.Code(err) != codes.Unauthenticated {
		t.Fatal(err)
	}
}
