package shop

import (
	"encoding/json"
	"math"
	"net/mail"
	"os"
	"time"

	"github.com/MirzaDgtu/ChronoStrata/internal/geometry"
	"github.com/MirzaDgtu/ChronoStrata/internal/pricing"
	"github.com/google/uuid"
)

type part struct {
	Paint    *geometry.Paint `json:"paint,omitempty"`
	ID       string          `json:"partId"`
	Quantity int             `json:"quantity"`
	Spool    string          `json:"spoolId,omitempty"`
	Size     []float64       `json:"sizeMm,omitempty"`
}
type quoteRequest struct {
	Model        string `json:"modelVersionId"`
	Parts        []part `json:"parts"`
	Email        string `json:"email"`
	Requirements string `json:"requirements,omitempty"`
}

type total struct {
	Currency string        `json:"currency"`
	Party    pricing.Money `json:"partyPrice"`
	Delivery pricing.Money `json:"delivery"`
	Grand    pricing.Money `json:"grandTotal"`
}
type plan struct {
	PreviousTotal  *total             `json:"previousTotal,omitempty"`
	PreviousExpiry *time.Time         `json:"previousExpiry,omitempty"`
	Colors         map[string]string  `json:"colors,omitempty"`
	Successor      string             `json:"successor,omitempty"`
	Rejection      string             `json:"rejection,omitempty"`
	PerPiece       map[string]int64   `json:"milligramsPerPiece"`
	Printer        string             `json:"printerId"`
	Profile        string             `json:"profileId"`
	Slicer         string             `json:"slicer"`
	Beds           []part             `json:"beds"`
	Materials      map[string]int64   `json:"milligrams"`
	Seconds        int64              `json:"seconds"`
	Start          time.Time          `json:"startsAt"`
	Ship           time.Time          `json:"shipAt"`
	Costs          *pricing.Breakdown `json:"costs,omitempty"`
}
type quote struct {
	Mode        string          `json:"deliveryMode,omitempty"`
	OptionID    string          `json:"optionId,omitempty"`
	Pending     bool            `json:"deliveryPending,omitempty"`
	ModelID     string          `json:"modelId,omitempty"`
	Geometry    json.RawMessage `json:"geometry,omitempty"`
	Machine     json.RawMessage `json:"machine,omitempty"`
	OrderID     string          `json:"orderId,omitempty"`
	ID          string          `json:"id"`
	State       string          `json:"state"`
	Model       string          `json:"modelVersionId"`
	Tariff      string          `json:"tariffProfileId"`
	Total       total           `json:"total"`
	Estimated   pricing.Money   `json:"estimatedPartyPrice"`
	Expires     time.Time       `json:"expiresAt"`
	Plan        plan            `json:"plan"`
	Input       quoteRequest    `json:"request"`
	Reservation string          `json:"reservationId,omitempty"`
}

func confirm(r *request) (any, error) {
	var id, state string
	var previewOnly bool
	err := r.row(`SELECT f.id,v.state,coalesce(v.metadata->'warnings' ? $3,false)
 FROM model_files f JOIN model_versions v ON v.model_file_id=f.id
 WHERE v.id=$1 AND f.owner_id=$2 AND NOT EXISTS(SELECT FROM model_versions n WHERE n.model_file_id=f.id AND n.version>v.version)
 FOR UPDATE OF f,v`, r.id, r.user, geometry.PreviewOnly).Scan(&id, &state, &previewOnly)
	if err != nil {
		return nil, err
	}
	if previewOnly || (state != "awaiting_confirmation" && state != "ready") {
		return nil, conflict
	}
	return object{"id": id, "versionId": r.id, "state": "ready"}, r.exec("UPDATE model_versions SET state='ready' WHERE id=$1", r.id)
}

const clearanceMM = 2

// Test-only conservative grid. Different parts never share a bed.
// These numbers are deliberately excluded from live pricing.
func layout(input quoteRequest, parts []geometry.Part, bed [3]int) (plan, error) {
	p := plan{Slicer: "test-grid-v1", Materials: map[string]int64{}, PerPiece: map[string]int64{}}
	sizes := map[string][3]float64{}
	faces := map[string]int{}
	for _, item := range parts {
		sizes[item.ID] = item.Size
		faces[item.ID] = item.Count / 3
	}
	seen := map[string]bool{}
	for _, item := range input.Parts {
		dims, ok := sizes[item.ID]
		if !ok || seen[item.ID] || item.Quantity < 1 || item.Quantity > 100 || uuid.Validate(item.Spool) != nil {
			return plan{}, invalid
		}
		seen[item.ID] = true
		if item.Size != nil {
			if len(item.Size) != len(dims) {
				return plan{}, invalid
			}
			for axis, mm := range item.Size {
				if !(mm >= 0.001 && mm <= 2000) {
					return plan{}, invalid
				}
				dims[axis] = mm
			}
		}
		x, y, z := int(math.Ceil(dims[0])), int(math.Ceil(dims[1])), int(math.Ceil(dims[2]))
		if min(x, y, z) < 1 || z > bed[2] {
			return plan{}, conflict
		}
		capacity := max((bed[0]/(x+clearanceMM))*(bed[1]/(y+clearanceMM)), (bed[1]/(x+clearanceMM))*(bed[0]/(y+clearanceMM)))
		if capacity == 0 {
			return plan{}, conflict
		}
		mg := int64(math.Ceil(float64(x)*float64(y)*float64(z)*0.31)) * int64(item.Quantity)
		amounts, err := item.filament(mg/int64(item.Quantity), faces[item.ID])
		if err != nil {
			return plan{}, err
		}
		for id, amount := range amounts {
			p.Materials[id] += amount * int64(item.Quantity)
		}
		item.Paint = nil // already stored in the quote input
		p.PerPiece[item.ID] = mg / int64(item.Quantity)
		p.Seconds += (mg + 4) / 5
		for n := item.Quantity; n > 0; n -= capacity {
			item.Quantity = min(n, capacity)
			p.Beds = append(p.Beds, item)
			if len(p.Beds) > 100 {
				return plan{}, invalid
			}
		}
	}
	p.Seconds += int64(300 * len(p.Beds))
	if p.Seconds > 30*86400 {
		return plan{}, conflict
	}
	return p, nil
}

func createQuote(r *request) (any, error) {
	in, err := parse[quoteRequest](r)
	if err != nil || len(in.Parts) == 0 || len(in.Parts) > 32 {
		return nil, invalid
	}
	email, err := mail.ParseAddress(in.Email)
	if err != nil || email.Address != in.Email {
		return nil, invalid
	}
	var m geometry.Model
	var state string
	var previewOnly bool
	err = r.row(`SELECT v.state,jsonb_build_object('parts',v.metadata->'parts'),coalesce(v.metadata->'warnings' ? $3,false)
 FROM model_versions v JOIN model_files f ON f.id=v.model_file_id
 WHERE v.id=$1 AND f.owner_id=$2 AND NOT EXISTS(SELECT FROM model_versions n WHERE n.model_file_id=f.id AND n.version>v.version)
 FOR UPDATE OF f`, in.Model, r.user, geometry.PreviewOnly).Scan(&state, &m, &previewOnly)
	if err != nil {
		return nil, err
	}
	if previewOnly || state != "ready" {
		return nil, conflict
	}
	q := quote{Model: in.Model, Input: in, State: "pending_operator", Expires: time.Now().UTC().Add(24 * time.Hour)}
	var rates tariff
	if err = r.row("SELECT id,snapshot FROM tariff_profiles ORDER BY created_at DESC,id LIMIT 1").Scan(&q.Tariff, &rates); err != nil {
		return nil, err
	}
	for i := range in.Parts {
		id, err := uuid.Parse(in.Parts[i].Spool)
		if err != nil {
			return nil, invalid
		}
		in.Parts[i].Spool = id.String()
	}
	colors := map[string]string{}
	var material string
	for _, part := range in.Parts {
		ids := []string{part.Spool}
		if part.Paint != nil {
			if len(in.Parts) != 1 || len(m.Parts) != 1 {
				return nil, invalid
			}
			if _, err := part.filament(1, m.Parts[0].Count/3); err != nil {
				return nil, err
			}
			ids = append(ids, part.Paint.Spools...)
		}
		for _, spool := range ids {
			var mat, color string
			if err = r.row("SELECT material,color FROM spools WHERE id=$1 AND active", spool).Scan(&mat, &color); err != nil {
				return nil, err
			}
			if material != "" && mat != material {
				return nil, conflict
			}
			colors[spool] = mat + " · " + color
			material = mat
		}
	}
	rows, err := r.tx.Query(r.ctx, `SELECT p.id,pr.id,p.build_x_mm,p.build_y_mm,p.build_z_mm,
 greatest(now()+interval '20 minutes',coalesce(max(b.ends_at),now()))
 FROM printers p JOIN print_profiles pr ON pr.printer_id=p.id AND pr.nozzle=p.nozzle_mm
 LEFT JOIN reservations b ON b.printer_id=p.id AND (b.state='consumed' OR (b.state='active' AND b.expires_at>now()))
 WHERE p.state='active' AND pr.material=$1 GROUP BY p.id,pr.id ORDER BY 6,p.id,pr.id`, material)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var printer, profile string
		var bed [3]int
		var start time.Time
		if err = rows.Scan(&printer, &profile, &bed[0], &bed[1], &bed[2], &start); err != nil {
			return nil, err
		}
		p, e := layout(in, m.Parts, bed)
		if e == invalid {
			return nil, e
		}
		if e != nil {
			continue
		}
		p.Printer, p.Profile, p.Start = printer, profile, start.UTC()
		// First daily 16:00 UTC pickup after production and two hours of QC.
		done := p.Start.Add(time.Duration(p.Seconds)*time.Second + 2*time.Hour)
		p.Ship = done.Truncate(24 * time.Hour).Add(16 * time.Hour)
		if p.Ship.Before(done) {
			p.Ship = p.Ship.Add(24 * time.Hour)
		}
		p.Colors = colors
		q.Plan = p
		break
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if q.Plan.Printer == "" {
		return nil, conflict
	}
	if os.Getenv("DELIVERY_MODE") == logisticsMode {
		q.Mode = logisticsMode
	}
	for id, mg := range q.Plan.Materials {
		if err = stock(r, id, mg); err != nil {
			return nil, err
		}
	}
	costs, err := productionCosts(q.Plan, rates, q.Mode)
	if err != nil {
		return nil, invalid
	}
	q.Plan.Costs = &costs
	q.Total = total{costs.Currency, costs.PartyPrice, costs.Delivery, costs.GrandTotal}
	return saveQuote(r, q)
}

// Local pickup uses the workshop packaging charge. For shipped orders the
// Logistics option already includes the chosen boxes.
func productionCosts(p plan, rates tariff, mode string) (pricing.Breakdown, error) {
	calc := rates.input()
	switch mode {
	case "", "legacy":
		calc.Delivery = 35000
	case "pickup":
	default:
		calc.Packaging = 0
	}
	calc.MachineSeconds = p.Seconds
	calc.LaborSeconds = int64(600 * len(p.Beds))
	for id, mg := range p.Materials {
		calc.Materials = append(calc.Materials, pricing.MaterialInput{ID: id, Milligrams: mg, PricePerKilogram: rates.PricePerKilogram})
	}
	return pricing.Calculate(calc)
}

func saveQuote(r *request, q quote) (any, error) {
	err := r.row(`INSERT INTO quotes(model_version_id,tariff_profile_id,version,state,currency,input_snapshot,output_snapshot,party_price,delivery_price,grand_total,expires_at)
 SELECT $1,$2,coalesce(max(version),0)+1,$3,$4,$5,$6,$7,$8,$9,$10 FROM quotes WHERE model_version_id=$1 RETURNING id`,
		q.Model, q.Tariff, q.State, q.Total.Currency, q.Input, q.Plan, q.Total.Party, q.Total.Delivery, q.Total.Grand, q.Expires).Scan(&q.ID)
	if err != nil {
		return nil, err
	}
	for _, p := range q.Input.Parts {
		if err = r.exec("INSERT INTO quote_items(quote_id,part_key,quantity,requirements) VALUES($1,$2,$3,$4)", q.ID, p.ID, p.Quantity, p); err != nil {
			return nil, err
		}
	}
	if q.Mode == logisticsMode {
		if err := r.exec("update quotes set delivery_mode=$2,option_id=nullif($3,'') where id=$1", q.ID, q.Mode, q.OptionID); err != nil {
			return nil, err
		}
		q.Pending = q.OptionID == ""
	}
	q.Estimated = q.Total.Party
	return q, nil
}

func loadQuote(r *request, id string) (quote, error) {
	var q quote
	err := r.row(`SELECT q.delivery_mode,coalesce(q.option_id,''),q.id,q.state,q.model_version_id,q.tariff_profile_id,q.input_snapshot,q.output_snapshot,
 q.currency,q.party_price,q.delivery_price,q.grand_total,q.expires_at,
 coalesce((SELECT id::text FROM reservations WHERE quote_id=q.id AND state='active' AND expires_at>now()),'')
 FROM quotes q JOIN model_versions v ON v.id=q.model_version_id JOIN model_files f ON f.id=v.model_file_id
 WHERE q.id=$1 AND ($2 OR f.owner_id=$3) FOR UPDATE OF f,q`, id, r.role != "guest", optionalID(r.user)).Scan(&q.Mode, &q.OptionID, &q.ID, &q.State, &q.Model, &q.Tariff, &q.Input, &q.Plan, &q.Total.Currency, &q.Total.Party, &q.Total.Delivery, &q.Total.Grand, &q.Expires, &q.Reservation)
	q.Pending = q.Mode == logisticsMode && q.OptionID == ""
	q.Estimated = q.Total.Party
	if q.Expires.Before(time.Now()) && q.State == "offered" {
		q.State = "expired"
	}
	return q, err
}
func readQuote(r *request) (any, error) {
	q, err := loadQuote(r, r.id)
	if err != nil {
		return nil, err
	}
	err = r.row(`SELECT model_file_id,metadata,coalesce((SELECT id::text FROM orders WHERE quote_id=$2),'') FROM model_versions WHERE id=$1`, q.Model, q.ID).Scan(&q.ModelID, &q.Geometry, &q.OrderID)
	if err == nil && r.role != "guest" {
		err = r.row(`SELECT jsonb_build_object('name',p.name,'profile',pr.name,'nozzle',p.nozzle_mm,'size',array[p.build_x_mm,p.build_y_mm,p.build_z_mm],
 'stock',(SELECT jsonb_object_agg(id,remaining_milligrams) FROM spools WHERE id::text=ANY($3))) FROM printers p JOIN print_profiles pr ON pr.printer_id=p.id WHERE p.id=$1 AND pr.id=$2`, q.Plan.Printer, q.Plan.Profile, spoolIDs(q)).Scan(&q.Machine)
	}
	return q, err
}
func spoolIDs(q quote) []string {
	ids := make([]string, 0, len(q.Plan.Materials))
	for id := range q.Plan.Materials {
		ids = append(ids, id)
	}
	return ids
}
func reject(r *request) (any, error) {
	if r.reason == "" {
		return nil, invalid
	}
	q, err := loadQuote(r, r.id)
	if err != nil {
		return nil, err
	}
	if q.State != "pending_operator" {
		return nil, conflict
	}
	q.State = "rejected"
	q.Plan.Rejection = r.reason
	return q, r.exec("UPDATE quotes SET state='rejected',output_snapshot=$2 WHERE id=$1", q.ID, q.Plan)
}

func review(r *request) (any, error) {
	in, err := parse[struct {
		TariffProfileID, Reason string
		Total                   total
		ExpiresAt               time.Time
	}](r)
	if err != nil || r.reason == "" || !in.ExpiresAt.After(time.Now()) || in.Total.Party <= 0 || in.Total.Delivery < 0 || in.Total.Grand <= 0 || in.Total.Grand != in.Total.Party+in.Total.Delivery {
		return nil, invalid
	}
	q, err := loadQuote(r, r.id)
	if err != nil {
		return nil, err
	}
	if q.Tariff != in.TariffProfileID || q.Total.Currency != in.Total.Currency {
		return nil, conflict
	}
	if q.Mode == logisticsMode && (in.Total.Delivery != 0 || q.OptionID != "") {
		return nil, conflict
	}
	previous := q.State
	priorPrice, priorExpiry := q.Total, q.Expires
	q.Plan.PreviousTotal, q.Plan.PreviousExpiry = &priorPrice, &priorExpiry
	q.Total, q.Expires, q.State, q.Estimated = in.Total, in.ExpiresAt, "offered", in.Total.Party
	if r.path == "/operator/quotes/{id}/versions" {
		if previous != "offered" && previous != "pending_operator" {
			return nil, conflict
		}
		if err = r.exec("UPDATE quotes SET state='superseded' WHERE id=$1", r.id); err != nil {
			return nil, err
		}
		if err = r.exec("UPDATE reservations SET state='released' WHERE quote_id=$1 AND state='active'", r.id); err != nil {
			return nil, err
		}
		q.Reservation = ""
		out, err := saveQuote(r, q)
		if err != nil {
			return nil, err
		}
		q = out.(quote)
		if err = r.exec("UPDATE quotes SET output_snapshot=jsonb_set(output_snapshot,'{successor}',to_jsonb($2::text)) WHERE id=$1", r.id, q.ID); err != nil {
			return nil, err
		}
	} else {
		if previous != "pending_operator" {
			return nil, conflict
		}
		if err = r.exec("UPDATE quotes SET state='offered',party_price=$2,delivery_price=$3,grand_total=$4,expires_at=$5,output_snapshot=$6 WHERE id=$1", q.ID, q.Total.Party, q.Total.Delivery, q.Total.Grand, q.Expires, q.Plan); err != nil {
			return nil, err
		}
	}
	return q, notify(r, "offer", q.Input.Email, object{"quoteId": q.ID, "path": "/quotes/" + q.ID})
}
