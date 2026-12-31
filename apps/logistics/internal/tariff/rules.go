package tariff

import (
	"errors"
	"math"
	"time"
)

type RateInput struct {
	At                                    time.Time
	Grams, MaxGrams, Packaging, Insurance int64
}
type Rule struct {
	Version                                                  string
	From, Until                                              time.Time
	Priority                                                 int
	Floor, Limit, Fixed, MarkupBPS, Subsidy, Cap, RoundGrams int64
}
type Breakdown struct {
	Version                                                    string
	Packaging, Transport, Insurance, Markup, Subsidy, Customer int64
}

var invalid = errors.New("invalid or unavailable tariff")

func Price(in RateInput, rules []Rule) (Breakdown, error) {
	if in.Grams < 1 || in.MaxGrams < in.Grams || in.MaxGrams > 1e9 || min(in.Packaging, in.Insurance) < 0 {
		return Breakdown{}, invalid
	}
	var best *Rule
	ambiguous := false
	for _, r := range rules {
		if r.Version == "" || min(r.Floor, r.Limit, r.Fixed, r.MarkupBPS, r.Subsidy, r.Cap, r.RoundGrams) < 0 || r.RoundGrams > 1e9 || r.MarkupBPS > 10000 || r.Limit > 0 && r.Limit < r.Floor {
			return Breakdown{}, invalid
		}
		step := max(1, r.RoundGrams)
		grams := (in.MaxGrams + step - 1) / step * step
		if grams < r.Floor || r.Limit > 0 && grams > r.Limit || in.At.Before(r.From) || !r.Until.IsZero() && !in.At.Before(r.Until) {
			continue
		}
		if best == nil || best.Priority < r.Priority {
			best = &r
			ambiguous = false
		} else if best.Priority == r.Priority {
			ambiguous = true
		}
	}
	if best == nil || ambiguous || best.Fixed > (math.MaxInt64-9999)/max(1, best.MarkupBPS) {
		return Breakdown{}, invalid
	}
	b := Breakdown{Version: best.Version, Packaging: in.Packaging, Insurance: in.Insurance, Transport: best.Fixed, Markup: (best.Fixed*best.MarkupBPS + 9999) / 10000, Subsidy: min(best.Subsidy, best.Cap)}
	for _, amount := range []int64{b.Transport, b.Packaging, b.Insurance, b.Markup} {
		if amount > math.MaxInt64-b.Customer {
			return Breakdown{}, invalid
		}
		b.Customer += amount
	}
	if b.Customer < b.Subsidy {
		return Breakdown{}, invalid
	}
	b.Customer -= b.Subsidy
	return b, nil
}
