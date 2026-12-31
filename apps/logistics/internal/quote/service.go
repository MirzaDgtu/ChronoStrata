package quote

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"errors"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
	"sync/atomic"
	"time"
)

var RateErrors atomic.Uint64

type Service struct {
	v1.UnimplementedLogisticsServer
	DB *pgxpool.Pool
}

func Authorize(secret string) grpc.UnaryServerInterceptor {
	return func(ctx context.Context, req any, info *grpc.UnaryServerInfo, next grpc.UnaryHandler) (any, error) {
		values := metadata.ValueFromIncomingContext(ctx, "authorization")
		if len(secret) < 32 || len(values) != 1 || subtle.ConstantTimeCompare([]byte(values[0]), []byte("Bearer "+secret)) != 1 {
			return nil, status.Error(codes.Unauthenticated, "missing service credentials")
		}
		switch info.FullMethod {
		case v1.Logistics_GetOptionSnapshot_FullMethodName, v1.Logistics_GetPlanSnapshot_FullMethodName, v1.Logistics_ConfirmHandover_FullMethodName, v1.Logistics_Quote_FullMethodName, v1.Logistics_ValidateOption_FullMethodName:
			return next(ctx, req)
		default:
			return nil, status.Error(codes.PermissionDenied, "operation denied")
		}
	}
}

var invalid = status.Error(codes.InvalidArgument, "invalid quote input")
var unavailable = status.Error(codes.Unavailable, "quote storage unavailable")
var stale = status.Error(codes.FailedPrecondition, "option no longer valid")

func offer(in *v1.QuoteRequest, now time.Time) (*v1.DeliveryOption, error) {
	if in.GetOriginId() == "" || in.ProductionQuoteId == "" || in.Revision < 1 || in.ReadyAt <= 0 || len(in.Items) == 0 {
		return nil, invalid
	}
	for _, i := range in.Items {
		if i.GetPartId() == "" || i.Quantity <= 0 || min(i.X, i.Y, i.Z) <= 0 {
			return nil, invalid
		}
	}
	if in.Method != "pickup" || in.Destination != "" || in.PointId != "" || in.Carrier != "" {
		return nil, invalid
	}
	return &v1.DeliveryOption{OptionId: rand.Text(), Method: "pickup", Channel: "workshop", Carrier: "own", TariffVersion: pickupTariff, Currency: "RUB", ValidUntil: now.Add(15 * time.Minute).Unix(), DeliveryFrom: in.ReadyAt, DeliveryTo: in.ReadyAt}, nil
}

const pickupTariff = "pickup-test-v1"

func valid(o *v1.DeliveryOption, now time.Time) bool {
	return now.Unix() < o.ValidUntil && !o.ReviewRequired && o.TariffVersion == pickupTariff && o.CustomerAmount == 0
}
func (s *Service) Quote(ctx context.Context, in *v1.QuoteRequest) (*v1.QuoteResponse, error) {
	o, packing, err := s.calculate(ctx, in, time.Now())
	if err != nil {
		RateErrors.Add(1)
		return nil, err
	}
	input, err := proto.Marshal(in)
	if err != nil {
		return nil, invalid
	}
	snapshot, err := proto.Marshal(o)
	if err != nil {
		return nil, invalid
	}
	tag, err := s.DB.Exec(ctx, `insert into delivery_options(id,origin_id,production_quote_id,revision,input,snapshot,valid_until,packing)
 select $1,id,$3,$4,$5,$6,$7,$8 from origins where id=$2 and active`, o.OptionId, in.OriginId, in.ProductionQuoteId, in.Revision, input, snapshot, time.Unix(o.ValidUntil, 0), packing)
	if err != nil {
		return nil, unavailable
	}
	if tag.RowsAffected() != 1 {
		return nil, stale
	}
	return &v1.QuoteResponse{Options: []*v1.DeliveryOption{o}}, nil
}

// GetOptionSnapshot reads the agreed price even after expiry or a tariff change.
func (s *Service) GetOptionSnapshot(ctx context.Context, in *v1.OptionRequest) (*v1.DeliveryOption, error) {
	var raw []byte
	err := s.DB.QueryRow(ctx, "select snapshot from delivery_options where id=$1", in.OptionId).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, status.Error(codes.NotFound, "option missing")
	}
	var option v1.DeliveryOption
	if err != nil || proto.Unmarshal(raw, &option) != nil {
		return nil, unavailable
	}
	return &option, nil
}

func (s *Service) ValidateOption(ctx context.Context, in *v1.ValidateOptionRequest) (*v1.DeliveryOption, error) {
	var input, snapshot []byte
	err := s.DB.QueryRow(ctx, `select d.input,d.snapshot from delivery_options d join origins o on o.id=d.origin_id where d.id=$1 and o.active`, in.OptionId).Scan(&input, &snapshot)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, stale
	}
	if err != nil {
		return nil, unavailable
	}
	var original v1.QuoteRequest
	var o v1.DeliveryOption
	if proto.Unmarshal(input, &original) != nil || proto.Unmarshal(snapshot, &o) != nil {
		return nil, unavailable
	}
	now := time.Now()
	if !proto.Equal(in.Input, &original) || now.Unix() >= o.ValidUntil || o.ReviewRequired {
		return nil, stale
	}
	if o.Method != "pickup" || original.Split {
		fresh, _, err := s.calculate(ctx, &original, now)
		if err != nil {
			RateErrors.Add(1)
			return nil, err
		}
		fresh.OptionId = o.OptionId
		fresh.ValidUntil = o.ValidUntil
		if !proto.Equal(fresh, &o) {
			return nil, stale
		}
	} else if !valid(&o, now) {
		return nil, stale
	}
	return &o, nil
}
