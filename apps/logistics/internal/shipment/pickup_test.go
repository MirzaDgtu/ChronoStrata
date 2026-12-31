package shipment

import (
	"context"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"testing"
)

func TestHandoverRequiresActor(t *testing.T) {
	_, err := Confirm(context.Background(), nil, &v1.HandoverRequest{ShipmentId: "x", RequestId: "key", Revision: 1})
	if status.Code(err) != codes.InvalidArgument {
		t.Fatal(err)
	}
}
