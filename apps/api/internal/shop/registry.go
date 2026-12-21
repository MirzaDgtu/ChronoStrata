package shop

import (
	"encoding/json"
	"strings"

	"github.com/MirzaDgtu/ChronoStrata/internal/pricing"
	"github.com/google/uuid"
)

type tariff struct {
	Currency                                                                                            string
	PricePerKilogram, MachineHourlyRate, LaborHourlyRate, Packaging, MinimumPartyPrice, FixedPaymentFee pricing.Money
	DefectBasisPoints, MarginBasisPoints, PaymentBasisPoints, TaxBasisPoints                            int64
}

func (t tariff) input() pricing.Input {
	return pricing.Input{Currency: t.Currency, MachineHourlyRate: t.MachineHourlyRate, LaborHourlyRate: t.LaborHourlyRate, Packaging: t.Packaging, MinimumPartyPrice: t.MinimumPartyPrice, FixedPaymentFee: t.FixedPaymentFee, DefectBasisPoints: t.DefectBasisPoints, MarginBasisPoints: t.MarginBasisPoints, PaymentBasisPoints: t.PaymentBasisPoints, TaxBasisPoints: t.TaxBasisPoints}
}
func createTariff(r *request) (any, error) {
	t, err := parse[tariff](r)
	var fields object
	if err != nil || json.Unmarshal(r.body, &fields) != nil || len(fields) != 11 || t.Currency != "RUB" || t.PricePerKilogram <= 0 {
		return nil, invalid
	}
	for _, v := range fields {
		if v == nil {
			return nil, invalid
		}
	}
	if _, err = pricing.Calculate(t.input()); err != nil {
		return nil, invalid
	}
	return r.resource("INSERT INTO tariff_profiles(version,currency,snapshot) VALUES($1,$2,$3) RETURNING id", uuid.NewString(), t.Currency, json.RawMessage(r.body))
}

func createPrinter(r *request) (any, error) {
	p, err := parse[struct {
		Name    string
		X, Y, Z int
		Nozzle  float64
	}](r)
	if err != nil || strings.TrimSpace(p.Name) == "" || min(p.X, p.Y, p.Z) < 1 || max(p.X, p.Y, p.Z) > 2000 || p.Nozzle < 0.1 || p.Nozzle > 2 {
		return nil, invalid
	}
	return r.resource(`INSERT INTO printers(name,state,build_x_mm,build_y_mm,build_z_mm,nozzle_mm) VALUES($1,'active',$2,$3,$4,$5) RETURNING id`, p.Name, p.X, p.Y, p.Z, p.Nozzle)
}
func createProfile(r *request) (any, error) {
	p, err := parse[struct {
		PrinterID, Name, Material string
		Nozzle                    float64
	}](r)
	if err != nil || p.Name == "" || p.Material == "" || p.Nozzle < 0.1 {
		return nil, invalid
	}
	return r.resource(`INSERT INTO print_profiles(printer_id,name,material,nozzle)
 SELECT id,$2,$3,$4 FROM printers WHERE id=$1 AND nozzle_mm=$4 RETURNING id`, p.PrinterID, p.Name, p.Material, p.Nozzle)
}
func createSpool(r *request) (any, error) {
	p, err := parse[struct {
		Material, Color string
		Milligrams      int64
	}](r)
	if err != nil || p.Material == "" || p.Color == "" || p.Milligrams < 1 {
		return nil, invalid
	}
	return r.resource(`INSERT INTO spools(material,color,remaining_milligrams,price_per_kilogram) VALUES($1,$2,$3,0) RETURNING id`, p.Material, p.Color, p.Milligrams)
}

func catalog(r *request) (any, error) {
	var rows json.RawMessage
	err := r.row(`SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'material',material,'color',color) ORDER BY id),'[]')
 FROM spools WHERE active AND remaining_milligrams>0`).Scan(&rows)
	return object{"spools": rows}, err
}
