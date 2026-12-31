package packaging

import (
	"errors"
	"math"
)

type Size [3]int
type Item struct {
	Size                Size
	Quantity, Clearance int
	Grams, MaxGrams     int64
	Fragile, Rotate     bool
	Group               string
}
type Box struct {
	ID, Group       string
	Inside, Outside Size
	Grams, Cost     int64
	Protection      int
}
type Parcel struct {
	Box             Box
	Count           int
	Grams, MaxGrams int64
}
type PackingPlan struct {
	Parcels []Parcel
	Total   int64
}

var Review = errors.New("manual packing review required")

func Plan(items []Item, boxes []Box) (PackingPlan, error) {
	return Optimize(items, boxes, func(p Parcel) (int64, error) { return p.Box.Cost, nil })
}

// Separate item lines conservatively. Use a rectangular grid for identical units.
func capacity(i Item, b Box) int {
	if b.ID == "" || b.Cost < 0 || b.Grams <= 0 || b.Grams > 1e7 || b.Protection < 0 || b.Protection > 10000 || b.Group != "" && i.Group != b.Group {
		return 0
	}
	d := i.Size
	for k, x := range d {
		if x < 1 || x > 10000 || b.Inside[k] < 1 || b.Outside[k] < b.Inside[k] || b.Outside[k] > 10000 {
			return 0
		}
		d[k] += 2 * (b.Protection + i.Clearance)
	}
	x, y, z := d[0], d[1], d[2]
	best := 0
	for _, s := range []Size{d, {x, z, y}, {y, x, z}, {y, z, x}, {z, x, y}, {z, y, x}} {
		n := 1
		for k, v := range s {
			n = min(i.Quantity, n*(b.Inside[k]/v))
		}
		best = max(best, n)
		if !i.Rotate {
			break
		}
	}
	if i.Fragile {
		return min(1, best)
	}
	return best
}

// Optimize minimizes the full rounded parcel price over feasible partitions.
func Optimize(items []Item, boxes []Box, price func(Parcel) (int64, error)) (PackingPlan, error) {
	var plan PackingPlan
	if len(items) == 0 {
		return plan, Review
	}
	for _, i := range items {
		if i.Quantity < 1 || i.Quantity > 100 || i.Clearance < 0 || i.Clearance > 10000 || i.Grams <= 0 || i.MaxGrams < i.Grams || i.MaxGrams > 1e7 {
			return PackingPlan{}, Review
		}
		cost := make([]int64, i.Quantity+1)
		pick := make([]Parcel, i.Quantity+1)
		for n := 1; n <= i.Quantity; n++ {
			cost[n] = math.MaxInt64
			for _, b := range boxes {
				limit := min(n, capacity(i, b))
				for k := 1; k <= limit; k++ {
					p := Parcel{b, k, b.Grams + i.Grams*int64(k), b.Grams + i.MaxGrams*int64(k)}
					c, err := price(p)
					if err != nil || c < 0 || c >= math.MaxInt64-cost[n-k] {
						continue
					}
					if c+cost[n-k] < cost[n] {
						cost[n] = c + cost[n-k]
						pick[n] = p
					}
				}
			}
		}
		if cost[i.Quantity] >= math.MaxInt64-plan.Total {
			return PackingPlan{}, Review
		}
		plan.Total += cost[i.Quantity]
		for n := i.Quantity; n > 0; n -= pick[n].Count {
			plan.Parcels = append(plan.Parcels, pick[n])
		}
	}
	return plan, nil
}
