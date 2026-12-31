package shipment

import (
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"maps"
)

func matches(o *v1.DeliveryOption, p *v1.FulfillmentRequested) bool {
	if len(o.Parts) == 0 {
		return len(p.Allocations) == 1
	}
	if len(p.Allocations) != len(o.Parts) {
		return false
	}
	for i, part := range o.Parts {
		if !maps.Equal(part.Quantities, p.Allocations[i].Quantities) {
			return false
		}
	}
	return true
}
