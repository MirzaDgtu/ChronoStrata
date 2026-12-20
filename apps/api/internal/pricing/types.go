package pricing

import "errors"

var (
	ErrInvalidInput = errors.New("invalid pricing input")
	ErrOverflow     = errors.New("pricing amount overflow")
)

type Money int64

type MaterialInput struct {
	ID               string
	Milligrams       int64
	PricePerKilogram Money
}

type Input struct {
	Currency           string
	Materials          []MaterialInput
	MachineSeconds     int64
	MachineHourlyRate  Money
	LaborSeconds       int64
	LaborHourlyRate    Money
	Packaging          Money
	DefectBasisPoints  int64
	MinimumPartyPrice  Money
	MarginBasisPoints  int64
	PaymentBasisPoints int64
	FixedPaymentFee    Money
	TaxBasisPoints     int64
	Delivery           Money
}

type Breakdown struct {
	Currency       string
	MaterialCost   Money
	MachineCost    Money
	LaborCost      Money
	Packaging      Money
	DefectReserve  Money
	ProductionCost Money
	Margin         Money
	PaymentFee     Money
	Tax            Money
	PartyPrice     Money
	Delivery       Money
	GrandTotal     Money
}
