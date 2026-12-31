package logistics

import (
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"testing"
)

func TestContactsRequireAuthority(t *testing.T) {
	_, err := (&Contacts{}).GetDispatchDetails(t.Context(), &v1.DetailsRequest{ShipmentId: "x"})
	if status.Code(err) != codes.Unauthenticated {
		t.Fatal(err)
	}
}
