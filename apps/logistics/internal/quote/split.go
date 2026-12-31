package quote

import (
	"context"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/packaging"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"google.golang.org/protobuf/proto"
	"math"
	"os"
	"time"
)

// A split offer binds each half's quantities, price and window before acceptance.
func (s *Service) calculate(ctx context.Context, in *v1.QuoteRequest, now time.Time) (*v1.DeliveryOption, []*packaging.PackingPlan, error) {
	groups := []*v1.QuoteRequest{in}
	if in.Split {
		if os.Getenv("LOGISTICS_SPLIT") != "1" {
			return nil, nil, invalid
		}
		groups = nil
		for i := range 2 {
			group := proto.CloneOf(in)
			group.Items = nil
			group.Split = false
			extra := 0
			for _, item := range in.Items {
				if item.GetQuantity() < 1 || item.Quantity > 100 {
					return nil, nil, invalid
				}
				part := proto.CloneOf(item)
				part.Quantity = item.Quantity / 2
				if item.Quantity%2 == 1 {
					if extra == i {
						part.Quantity++
					}
					extra = 1 - extra
				}
				if part.Quantity > 0 {
					group.Items = append(group.Items, part)
				}
			}
			if len(group.Items) == 0 {
				return nil, nil, invalid
			}
			groups = append(groups, group)
		}
	}
	var o *v1.DeliveryOption
	var packing []*packaging.PackingPlan
	for _, g := range groups {
		sub, pack, err := s.rate(ctx, g, now)
		if err != nil {
			return nil, nil, err
		}
		packing = append(packing, pack)
		if o == nil {
			o = proto.CloneOf(sub)
			o.CustomerAmount = 0
		}
		if sub.TariffVersion != o.TariffVersion || sub.CustomerAmount > math.MaxInt64-o.CustomerAmount {
			return nil, nil, stale
		}
		o.CustomerAmount += sub.CustomerAmount
		o.ReviewRequired = o.ReviewRequired || sub.ReviewRequired
		quantities := map[string]int32{}
		for _, item := range g.Items {
			quantities[item.PartId] = item.Quantity
		}
		o.Parts = append(o.Parts, &v1.OptionPart{Quantities: quantities, CustomerAmount: sub.CustomerAmount, DeliveryFrom: sub.DeliveryFrom, DeliveryTo: sub.DeliveryTo})
	}
	return o, packing, nil
}
