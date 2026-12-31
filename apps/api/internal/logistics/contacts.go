package logistics

import (
	"context"
	"crypto/subtle"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

type Contacts struct {
	v1.UnimplementedDispatchContactsServer
	Pool   *pgxpool.Pool
	Secret string
}

func (c *Contacts) GetDispatchDetails(ctx context.Context, r *v1.DetailsRequest) (*v1.DispatchDetails, error) {
	auth := metadata.ValueFromIncomingContext(ctx, "authorization")
	if len(c.Secret) < 32 || len(auth) != 1 || subtle.ConstantTimeCompare([]byte("Bearer "+c.Secret), []byte(auth[0])) != 1 {
		return nil, status.Error(codes.Unauthenticated, "service credentials required")
	}
	var out v1.DispatchDetails
	err := c.Pool.QueryRow(ctx, `select o.recipient,o.address from order_shipments s join orders o on o.id=s.order_id
 join payments p on p.order_id=o.id where s.shipment_id=$1 and s.state='dispatch_pending'
 and o.state='ready_to_ship' and p.state='succeeded' and o.delivery_snapshot is not null`, r.ShipmentId).Scan(&out.Recipient, &out.Address)
	if err != nil {
		return nil, status.Error(codes.NotFound, "dispatch not authorized")
	}
	return &out, nil
}
