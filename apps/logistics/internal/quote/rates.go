package quote

import (
	"context"
	"crypto/rand"
	"errors"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/packaging"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/providers/courier"
	"github.com/MirzaDgtu/ChronoStrata/apps/logistics/internal/tariff"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5"
	"os"
	"time"
)

type profile struct {
	Zone  courier.Zone
	Boxes []packaging.Box
	Rules []tariff.Rule
}

func (s *Service) rate(ctx context.Context, in *v1.QuoteRequest, now time.Time) (*v1.DeliveryOption, *packaging.PackingPlan, error) {
	if in.Method == "pickup" {
		o, err := offer(in, now)
		return o, nil, err
	}
	if (in.Method != "courier" && in.Method != "sandbox") || os.Getenv("LOGISTICS_SANDBOX") != "1" || in.Carrier != "" || in.PointId != "" || in.ReadyAt < 1 || in.Revision < 1 || in.ProductionQuoteId == "" {
		return nil, nil, invalid
	}
	if in.Method == "sandbox" {
		var ready bool
		if err := s.DB.QueryRow(ctx, "select exists(select from channel_health where channel='sandbox' and checked_at>now()-interval '10 seconds')").Scan(&ready); err != nil {
			return nil, nil, unavailable
		}
		if !ready {
			return nil, nil, stale
		}
	}
	var cfg profile
	var version string
	err := s.DB.QueryRow(ctx, "select version,config from rate_profiles where origin_id=$1 and method=$2 and enabled", in.OriginId, in.Method).Scan(&version, &cfg)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, stale
	}
	if err != nil {
		return nil, nil, unavailable
	}
	from, to, ok := cfg.Zone.Window(in.Destination, time.Unix(in.ReadyAt, 0))
	if !ok {
		return nil, nil, invalid
	}
	o := &v1.DeliveryOption{OptionId: rand.Text(), Method: in.Method, Carrier: "own", Channel: "sandbox", Currency: "RUB", TariffVersion: version, ValidUntil: now.Add(15 * time.Minute).Unix(), DeliveryFrom: from.Unix(), DeliveryTo: to.Unix()}
	if in.Method == "sandbox" {
		o.Carrier = "simulator"
	}
	var items []packaging.Item
	for _, p := range in.Items {
		if p.GetPartId() == "" || p.Grams > 1e7 {
			return nil, nil, invalid
		}
		items = append(items, packaging.Item{Size: packaging.Size{int(p.X), int(p.Y), int(p.Z)}, Quantity: int(p.Quantity), Grams: p.Grams, MaxGrams: p.Grams + (p.Grams+9)/10, Clearance: 2})
	}
	pack, err := packaging.Optimize(items, cfg.Boxes, func(p packaging.Parcel) (int64, error) {
		b, err := tariff.Price(tariff.RateInput{At: now, Grams: p.Grams, MaxGrams: p.MaxGrams, Packaging: p.Box.Cost}, cfg.Rules)
		if err == nil && b.Customer < b.Transport+b.Packaging+b.Insurance {
			return 0, packaging.Review
		}
		return b.Customer, err
	})
	if err != nil {
		o.ReviewRequired = true
		return o, nil, nil
	}
	o.CustomerAmount = pack.Total
	return o, &pack, nil
}
