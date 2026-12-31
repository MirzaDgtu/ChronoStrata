package providers

// Access records evidence checked for one channel and carrier pair.
// Customer pickup eligibility is independent of merchant drop-off permission.
type Access struct {
	Agreement, Configured, Credentials, Dropoff, VerifiedAdapter      bool
	PickupPoint, ReturnPoint, Insured, OriginTariff, ThirdPartyOrders bool
}

func Eligible(c Channel, a Access) bool {
	if c.Mode != Production || c.ID == "" || c.Adapter == nil || !a.VerifiedAdapter || !a.Agreement || !a.Configured || !a.Credentials || !a.Dropoff {
		return false
	}
	switch c.CarrierID {
	case "russianpost":
		return a.OriginTariff
	case "ozon":
		return a.ReturnPoint && a.Insured
	case "wb":
		return a.ThirdPartyOrders
	default:
		return false
	}
}
