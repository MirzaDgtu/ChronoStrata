package pricing

import (
	"errors"
	"math"
	"testing"
)

func TestCalculateSpecExample(t *testing.T) {
	in := specInput()
	got, err := Calculate(in)
	if err != nil {
		t.Fatalf("Calculate() error = %v", err)
	}

	if got.ProductionCost != 22000 {
		t.Errorf("ProductionCost = %d, want 22000", got.ProductionCost)
	}
	if got.PartyPrice != 30695 {
		t.Errorf("PartyPrice = %d, want 30695", got.PartyPrice)
	}
	if got.GrandTotal != 35695 {
		t.Errorf("GrandTotal = %d, want 35695", got.GrandTotal)
	}
	if got.PaymentFee != 1021 {
		t.Errorf("PaymentFee = %d, want 1021", got.PaymentFee)
	}
	if got.Tax != 1535 {
		t.Errorf("Tax = %d, want 1535", got.Tax)
	}
	if got.Margin != 6139 {
		t.Errorf("Margin = %d, want 6139", got.Margin)
	}
	if got.ProductionCost+got.Margin+got.PaymentFee+got.Tax != got.PartyPrice {
		t.Errorf("party price lines do not sum: %+v", got)
	}
}

func TestCalculateAppliesMinimumPartyPrice(t *testing.T) {
	in := specInput()
	in.MinimumPartyPrice = 40000
	got, err := Calculate(in)
	if err != nil {
		t.Fatalf("Calculate() error = %v", err)
	}

	if got.PartyPrice != 40000 {
		t.Errorf("PartyPrice = %d, want 40000", got.PartyPrice)
	}
	if got.GrandTotal != 45000 {
		t.Errorf("GrandTotal = %d, want 45000", got.GrandTotal)
	}
	if got.PaymentFee != 1300 {
		t.Errorf("PaymentFee = %d, want 1300", got.PaymentFee)
	}
	if got.Tax != 2000 {
		t.Errorf("Tax = %d, want 2000", got.Tax)
	}
	if got.Margin != 14700 {
		t.Errorf("Margin = %d, want 14700", got.Margin)
	}
	if got.ProductionCost+got.Margin+got.PaymentFee+got.Tax != got.PartyPrice {
		t.Errorf("party price lines do not sum: %+v", got)
	}
}

func TestCalculateRoundsUsageCostsUp(t *testing.T) {
	in := Input{
		Currency: "RUB",
		Materials: []MaterialInput{{
			ID:               "PLA",
			Milligrams:       1,
			PricePerKilogram: 1,
		}},
		MachineSeconds:    1,
		MachineHourlyRate: 1,
		LaborSeconds:      1,
		LaborHourlyRate:   1,
	}
	got, err := Calculate(in)
	if err != nil {
		t.Fatalf("Calculate() error = %v", err)
	}
	if got.MaterialCost != 1 || got.MachineCost != 1 || got.LaborCost != 1 {
		t.Fatalf("usage costs = %d, %d, %d; want 1, 1, 1", got.MaterialCost, got.MachineCost, got.LaborCost)
	}
	if got.ProductionCost != 3 || got.PartyPrice != 3 || got.GrandTotal != 3 {
		t.Fatalf("totals = %d, %d, %d; want 3, 3, 3", got.ProductionCost, got.PartyPrice, got.GrandTotal)
	}
}

func TestCalculateRejectsInvalidInput(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(*Input)
	}{
		{name: "negative material quantity", mutate: func(in *Input) { in.Materials[0].Milligrams = -1 }},
		{name: "negative material rate", mutate: func(in *Input) { in.Materials[0].PricePerKilogram = -1 }},
		{name: "negative machine time", mutate: func(in *Input) { in.MachineSeconds = -1 }},
		{name: "negative labor time", mutate: func(in *Input) { in.LaborSeconds = -1 }},
		{name: "negative packaging", mutate: func(in *Input) { in.Packaging = -1 }},
		{name: "negative minimum", mutate: func(in *Input) { in.MinimumPartyPrice = -1 }},
		{name: "negative fixed fee", mutate: func(in *Input) { in.FixedPaymentFee = -1 }},
		{name: "negative delivery", mutate: func(in *Input) { in.Delivery = -1 }},
		{name: "negative percentage", mutate: func(in *Input) { in.MarginBasisPoints = -1 }},
		{name: "percentage above one hundred", mutate: func(in *Input) { in.TaxBasisPoints = 10001 }},
		{name: "lowercase currency", mutate: func(in *Input) { in.Currency = "rub" }},
		{name: "short currency", mutate: func(in *Input) { in.Currency = "RU" }},
		{name: "non letter currency", mutate: func(in *Input) { in.Currency = "R1B" }},
		{name: "no remaining denominator", mutate: func(in *Input) {
			in.MarginBasisPoints = 9000
			in.PaymentBasisPoints = 500
			in.TaxBasisPoints = 500
		}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := specInput()
			tt.mutate(&in)
			_, err := Calculate(in)
			if !errors.Is(err, ErrInvalidInput) {
				t.Fatalf("Calculate() error = %v, want ErrInvalidInput", err)
			}
		})
	}
}

func TestCalculateRejectsOverflow(t *testing.T) {
	in := Input{
		Currency: "RUB",
		Materials: []MaterialInput{{
			ID:               "PLA",
			Milligrams:       math.MaxInt64,
			PricePerKilogram: math.MaxInt64,
		}},
	}
	_, err := Calculate(in)
	if !errors.Is(err, ErrOverflow) {
		t.Fatalf("Calculate() error = %v, want ErrOverflow", err)
	}
}

func TestCalculateAllowsZeroUsage(t *testing.T) {
	got, err := Calculate(Input{Currency: "RUB"})
	if err != nil {
		t.Fatalf("Calculate() error = %v", err)
	}
	if got.PartyPrice != 0 || got.GrandTotal != 0 {
		t.Fatalf("zero input totals = %d, %d; want 0, 0", got.PartyPrice, got.GrandTotal)
	}
}

func specInput() Input {
	return Input{
		Currency: "RUB",
		Materials: []MaterialInput{{
			ID:               "PLA",
			Milligrams:       1_000_000,
			PricePerKilogram: 10000,
		}},
		MachineSeconds:     3600,
		MachineHourlyRate:  5000,
		LaborSeconds:       3600,
		LaborHourlyRate:    3000,
		Packaging:          2000,
		DefectBasisPoints:  1000,
		MinimumPartyPrice:  25000,
		MarginBasisPoints:  2000,
		PaymentBasisPoints: 300,
		FixedPaymentFee:    100,
		TaxBasisPoints:     500,
		Delivery:           5000,
	}
}
