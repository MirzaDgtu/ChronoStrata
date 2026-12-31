package logistics

import (
	"context"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
	"os"
	"testing"
	"time"
)

func TestProjectionRecovery(t *testing.T) {
	plan := "plan"
	existing := map[string]int64{"a": 1, "b": 0}
	snapshot := &v1.PlanSnapshot{PlanId: plan, Shipments: []*v1.Shipment{{ShipmentId: "a", State: "delivered", Revision: 2}, {ShipmentId: "b", State: "ready_for_pickup", Revision: 1}}}
	missing, err := Compare(plan, existing, snapshot)
	if err != nil || len(missing) != 2 {
		t.Fatal(missing, err)
	}
	snapshot.Shipments[0].State = "dispatch_pending"
	if _, err := Compare(plan, existing, snapshot); err == nil {
		t.Fatal("unresolved external dispatch must be verified before resuming")
	}
	snapshot.Shipments[0].DispatchVerified = true
	if _, err := Compare(plan, existing, snapshot); err != nil {
		t.Fatal(err)
	}
	snapshot.Shipments[0].State = "delivered"
	existing["a"] = 2
	existing["b"] = 1
	if list, err := Compare(plan, existing, snapshot); err != nil || len(list) != 0 {
		t.Fatal(list, err)
	}
	snapshot.Shipments = snapshot.Shipments[:1]
	if _, err := Compare(plan, existing, snapshot); err == nil {
		t.Fatal("lost Logistics record requires investigation")
	}
	snapshot.Shipments = append(snapshot.Shipments, &v1.Shipment{ShipmentId: "b", Revision: 1})
	if _, err := Compare("other", existing, snapshot); err == nil {
		t.Fatal("wrong plan")
	}
}

type recoveryClient struct {
	v1.LogisticsClient
	saved *v1.DeliveryOption
}

func (c recoveryClient) GetOptionSnapshot(context.Context, *v1.OptionRequest, ...grpc.CallOption) (*v1.DeliveryOption, error) {
	return c.saved, nil
}

func TestOrderOptionRecovery(t *testing.T) {
	// Paid order before quality control. The original rate has already expired.
	expected := &v1.DeliveryOption{OptionId: "choice", ValidUntil: 1, CustomerAmount: 300}
	raw, err := proto.Marshal(expected)
	if err != nil {
		t.Fatal(err)
	}
	if err := verifyChoice(t.Context(), recoveryClient{}, raw); err == nil {
		t.Fatal("lost option accepted")
	}
	if err := verifyChoice(t.Context(), recoveryClient{saved: expected}, raw); err != nil {
		t.Fatal(err)
	}
	expected.CustomerAmount++
	if err := verifyChoice(t.Context(), recoveryClient{saved: expected}, raw); err == nil {
		t.Fatal("changed tariff accepted")
	}
}

func TestOptionSnapshotRPC(t *testing.T) {
	if os.Getenv("TEST_LOGISTICS_DATABASE_URL") == "" || os.Getenv("LOGISTICS_TARGET") == "" {
		t.Skip("make logistics-integration")
	}
	conn, err := Dial(os.Getenv("LOGISTICS_TARGET"), os.Getenv("LOGISTICS_TOKEN"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	c := v1.NewLogisticsClient(conn)
	ctx := t.Context()
	q, err := c.Quote(ctx, &v1.QuoteRequest{OriginId: "derbent-test", ProductionQuoteId: "before-qc", Revision: 1, ReadyAt: time.Now().Unix(), Method: "pickup", Items: []*v1.Item{{PartId: "part", Quantity: 1, X: 10, Y: 10, Z: 10}}})
	if err != nil || len(q.GetOptions()) != 1 {
		t.Fatal(err)
	}
	raw, err := proto.Marshal(q.Options[0])
	if err != nil {
		t.Fatal(err)
	}
	if err := verifyChoice(ctx, c, raw); err != nil {
		t.Fatal(err)
	}
	_, err = c.GetOptionSnapshot(ctx, &v1.OptionRequest{OptionId: "lost-after-restore"})
	if status.Code(err) != codes.NotFound {
		t.Fatal(err)
	}
}
