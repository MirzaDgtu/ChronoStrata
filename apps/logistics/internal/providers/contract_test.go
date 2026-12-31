package providers

import "testing"

func TestProviderEligibility(t *testing.T) {
	for _, id := range []string{"russianpost", "ozon", "wb"} {
		t.Run(id, func(t *testing.T) {
			p := Channel{ID: "aggregator", CarrierID: id, Mode: Production, Adapter: struct{}{}}
			if Eligible(p, Access{}) {
				t.Fatal("no agreement")
			}
			a := Access{Agreement: true, Configured: true, Credentials: true, Dropoff: true, ReturnPoint: true, Insured: true, OriginTariff: true, ThirdPartyOrders: true, VerifiedAdapter: true}
			if !Eligible(p, a) {
				t.Fatal("documented and verified channel disabled")
			}
			for _, flag := range []*bool{&a.Agreement, &a.Configured, &a.Credentials, &a.Dropoff, &a.VerifiedAdapter} {
				*flag = false
				if Eligible(p, a) {
					t.Fatal("missing prerequisite")
				}
				*flag = true
			}
		})
	}
}
func TestWBRequiresCommercialAccess(t *testing.T) {
	if Eligible(Channel{ID: "direct", CarrierID: "wb", Mode: Production, Adapter: struct{}{}}, Access{Agreement: true, Credentials: true, Configured: true, Dropoff: true, VerifiedAdapter: true}) {
		t.Fatal("WB commercial access missing")
	}
}
func TestPickupPointIsNotDropoff(t *testing.T) {
	if Eligible(Channel{ID: "direct", CarrierID: "ozon", Mode: Production, Adapter: struct{}{}}, Access{Agreement: true, Credentials: true, Configured: true, PickupPoint: true, ReturnPoint: true, Insured: true, VerifiedAdapter: true}) {
		t.Fatal("ordinary pickup point")
	}
}
