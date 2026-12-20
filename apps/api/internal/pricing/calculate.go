package pricing

import "math/big"

const basisPointsDenominator int64 = 10000

func Calculate(in Input) (Breakdown, error) {
	if err := validateInput(in); err != nil {
		return Breakdown{}, err
	}

	materialCost := Money(0)
	var err error
	for _, material := range in.Materials {
		var lineCost Money
		lineCost, err = ceilRatio(material.Milligrams, int64(material.PricePerKilogram), 1_000_000)
		if err != nil {
			return Breakdown{}, err
		}
		materialCost, err = add(materialCost, lineCost)
		if err != nil {
			return Breakdown{}, err
		}
	}

	machineCost, err := ceilRatio(in.MachineSeconds, int64(in.MachineHourlyRate), 3600)
	if err != nil {
		return Breakdown{}, err
	}
	laborCost, err := ceilRatio(in.LaborSeconds, int64(in.LaborHourlyRate), 3600)
	if err != nil {
		return Breakdown{}, err
	}
	directCost, err := add(materialCost, machineCost, laborCost, in.Packaging)
	if err != nil {
		return Breakdown{}, err
	}
	defectReserve, err := percentage(directCost, in.DefectBasisPoints)
	if err != nil {
		return Breakdown{}, err
	}
	productionCost, err := add(directCost, defectReserve)
	if err != nil {
		return Breakdown{}, err
	}

	denominator := basisPointsDenominator - in.MarginBasisPoints - in.PaymentBasisPoints - in.TaxBasisPoints
	costWithFixedFee, err := add(productionCost, in.FixedPaymentFee)
	if err != nil {
		return Breakdown{}, err
	}
	partyPrice, err := ceilRatio(int64(costWithFixedFee), basisPointsDenominator, denominator)
	if err != nil {
		return Breakdown{}, err
	}
	if partyPrice < in.MinimumPartyPrice {
		partyPrice = in.MinimumPartyPrice
	}

	paymentPercentage, err := percentage(partyPrice, in.PaymentBasisPoints)
	if err != nil {
		return Breakdown{}, err
	}
	paymentFee, err := add(paymentPercentage, in.FixedPaymentFee)
	if err != nil {
		return Breakdown{}, err
	}
	tax, err := percentage(partyPrice, in.TaxBasisPoints)
	if err != nil {
		return Breakdown{}, err
	}
	allocated, err := add(productionCost, paymentFee, tax)
	if err != nil {
		return Breakdown{}, err
	}
	if allocated > partyPrice {
		return Breakdown{}, ErrInvalidInput
	}
	margin := partyPrice - allocated
	grandTotal, err := add(partyPrice, in.Delivery)
	if err != nil {
		return Breakdown{}, err
	}

	return Breakdown{
		Currency:       in.Currency,
		MaterialCost:   materialCost,
		MachineCost:    machineCost,
		LaborCost:      laborCost,
		Packaging:      in.Packaging,
		DefectReserve:  defectReserve,
		ProductionCost: productionCost,
		Margin:         margin,
		PaymentFee:     paymentFee,
		Tax:            tax,
		PartyPrice:     partyPrice,
		Delivery:       in.Delivery,
		GrandTotal:     grandTotal,
	}, nil
}

func validateInput(in Input) error {
	if !validCurrency(in.Currency) {
		return ErrInvalidInput
	}
	for _, material := range in.Materials {
		if material.Milligrams < 0 || material.PricePerKilogram < 0 {
			return ErrInvalidInput
		}
	}
	if in.MachineSeconds < 0 || in.MachineHourlyRate < 0 ||
		in.LaborSeconds < 0 || in.LaborHourlyRate < 0 ||
		in.Packaging < 0 || in.MinimumPartyPrice < 0 ||
		in.FixedPaymentFee < 0 || in.Delivery < 0 {
		return ErrInvalidInput
	}
	for _, value := range []int64{
		in.DefectBasisPoints,
		in.MarginBasisPoints,
		in.PaymentBasisPoints,
		in.TaxBasisPoints,
	} {
		if value < 0 || value > basisPointsDenominator {
			return ErrInvalidInput
		}
	}
	if in.MarginBasisPoints+in.PaymentBasisPoints+in.TaxBasisPoints >= basisPointsDenominator {
		return ErrInvalidInput
	}
	return nil
}

func validCurrency(currency string) bool {
	if len(currency) != 3 {
		return false
	}
	for i := range currency {
		if currency[i] < 'A' || currency[i] > 'Z' {
			return false
		}
	}
	return true
}

func percentage(amount Money, basisPoints int64) (Money, error) {
	return ceilRatio(int64(amount), basisPoints, basisPointsDenominator)
}

func ceilRatio(multiplicand, multiplier, divisor int64) (Money, error) {
	var numerator big.Int
	numerator.Mul(big.NewInt(multiplicand), big.NewInt(multiplier))
	numerator.Add(&numerator, big.NewInt(divisor-1))
	numerator.Quo(&numerator, big.NewInt(divisor))
	if !numerator.IsInt64() {
		return 0, ErrOverflow
	}
	return Money(numerator.Int64()), nil
}

func add(values ...Money) (Money, error) {
	var sum big.Int
	for _, value := range values {
		sum.Add(&sum, big.NewInt(int64(value)))
	}
	if !sum.IsInt64() {
		return 0, ErrOverflow
	}
	return Money(sum.Int64()), nil
}
