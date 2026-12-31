package shop

import (
	"errors"
	"github.com/MirzaDgtu/ChronoStrata/internal/geometry"
	"github.com/MirzaDgtu/ChronoStrata/internal/logistics"
	"github.com/MirzaDgtu/ChronoStrata/internal/pricing"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
	"math"
	"os"
	"time"
)

const logisticsMode = "logistics_v1"

var needRPC = errors.New("logistics call required")

type deliveryCall struct {
	handover  *v1.HandoverRequest
	confirmed bool
	input     *v1.QuoteRequest
	id        string
	options   []*v1.DeliveryOption
	checked   *v1.DeliveryOption
}

// finishRPC runs only after BeginFunc has rolled back the preflight transaction.
// Repeating the handler reacquires locks, checks idempotency and validates the snapshot.
func (r *request) finishRPC() error {
	c, err := logistics.Dial(os.Getenv("LOGISTICS_TARGET"), os.Getenv("LOGISTICS_TOKEN"))
	if err != nil {
		return unavailable
	}
	defer c.Close()
	client := v1.NewLogisticsClient(c)
	d := &r.delivery
	if d.handover != nil {
		_, err = client.ConfirmHandover(r.ctx, d.handover)
		d.confirmed = err == nil
	} else if d.id == "" {
		var reply *v1.QuoteResponse
		reply, err = client.Quote(r.ctx, d.input)
		if err == nil {
			d.options = reply.Options
		}
	} else {
		d.checked, err = client.ValidateOption(r.ctx, &v1.ValidateOptionRequest{OptionId: d.id, Input: d.input})
	}
	switch status.Code(err) {
	case codes.OK:
		return nil
	case codes.InvalidArgument:
		return invalid
	case codes.FailedPrecondition, codes.NotFound:
		return conflict
	default:
		return unavailable
	}
}

type choice struct {
	ID       string    `json:"optionId"`
	Method   string    `json:"method"`
	Carrier  string    `json:"carrier"`
	Channel  string    `json:"channel"`
	Currency string    `json:"currency"`
	Amount   int64     `json:"customerAmount"`
	Until    time.Time `json:"validUntil"`
	From     time.Time `json:"deliveryFrom"`
	To       time.Time `json:"deliveryTo"`
	Review   bool      `json:"reviewRequired"`
	Parts    []object  `json:"parts"`
}

func deliveryOptions(r *request) (any, error) {
	in, err := parse[struct {
		Method, DeliveryAddress, Carrier, PointID string
		Split                                     bool
	}](r)
	if err != nil {
		return nil, err
	}
	q, err := loadQuote(r, r.id)
	if err != nil {
		return nil, err
	}
	if q.Mode != logisticsMode || q.State != "offered" || q.OptionID != "" {
		return nil, conflict
	}
	if err := current(r, q); err != nil {
		return nil, err
	}
	input := &v1.QuoteRequest{Split: in.Split, OriginId: "derbent-test", ProductionQuoteId: q.ID, Method: in.Method, Destination: in.DeliveryAddress, Carrier: in.Carrier, PointId: in.PointID, ReadyAt: q.Plan.Ship.Unix()}
	var model geometry.Model
	if err := r.row("select q.version,jsonb_build_object('parts',v.metadata->'parts') from quotes q join model_versions v on v.id=q.model_version_id where q.id=$1", q.ID).Scan(&input.Revision, &model); err != nil {
		return nil, err
	}
	for _, p := range q.Input.Parts {
		size := p.Size
		if size == nil {
			for _, m := range model.Parts {
				if m.ID == p.ID {
					size = m.Size[:]
					break
				}
			}
		}
		if len(size) != 3 {
			return nil, conflict
		}
		input.Items = append(input.Items, &v1.Item{PartId: p.ID, Quantity: int32(p.Quantity), X: int32(math.Ceil(size[0])), Y: int32(math.Ceil(size[1])), Z: int32(math.Ceil(size[2])), Grams: (q.Plan.PerPiece[p.ID] + 999) / 1000})
	}
	if r.delivery.input == nil {
		r.delivery.input = input
		return nil, needRPC
	}
	if !proto.Equal(input, r.delivery.input) {
		return nil, conflict
	}
	raw, err := proto.Marshal(input)
	if err != nil {
		return nil, err
	}
	choices := []choice{}
	for _, o := range r.delivery.options {
		snapshot, err := proto.Marshal(o)
		if err != nil {
			return nil, err
		}
		if err := r.exec("insert into delivery_choices values($1,$2,$3,$4)", o.OptionId, q.ID, raw, snapshot); err != nil {
			return nil, err
		}
		parts := []object{}
		for _, part := range o.Parts {
			parts = append(parts, object{"quantities": part.Quantities, "customerAmount": part.CustomerAmount, "deliveryFrom": time.Unix(part.DeliveryFrom, 0).UTC(), "deliveryTo": time.Unix(part.DeliveryTo, 0).UTC()})
		}
		choices = append(choices, choice{o.OptionId, o.Method, o.Carrier, o.Channel, o.Currency, o.CustomerAmount, time.Unix(o.ValidUntil, 0).UTC(), time.Unix(o.DeliveryFrom, 0).UTC(), time.Unix(o.DeliveryTo, 0).UTC(), o.ReviewRequired, parts})
	}
	return object{"options": choices}, nil
}

func checkOption(r *request, q quote, id string) (*v1.DeliveryOption, error) {
	if id == "" || q.Mode != logisticsMode || q.OptionID != "" && q.OptionID != id {
		return nil, conflict
	}
	var raw, snapshot []byte
	var found bool
	err := r.row("select input,snapshot,quote_id=$2 from delivery_choices where option_id=$1", id, q.ID).Scan(&raw, &snapshot, &found)
	if err != nil || (!found && q.OptionID == "") {
		return nil, conflict
	}
	var input v1.QuoteRequest
	var option v1.DeliveryOption
	if proto.Unmarshal(raw, &input) != nil || proto.Unmarshal(snapshot, &option) != nil || option.ValidUntil <= time.Now().Unix() || option.ReviewRequired || option.Currency != q.Total.Currency || option.CustomerAmount < 0 {
		return nil, conflict
	}
	if r.delivery.checked == nil {
		r.delivery = deliveryCall{input: &input, id: id}
		return nil, needRPC
	}
	if !proto.Equal(&input, r.delivery.input) || !proto.Equal(&option, r.delivery.checked) {
		return nil, conflict
	}
	return &option, nil
}

func selectDelivery(r *request) (any, error) {
	in, err := parse[struct{ OptionID string }](r)
	if err != nil {
		return nil, err
	}
	q, err := loadQuote(r, r.id)
	if err != nil {
		return nil, err
	}
	if q.State != "offered" || q.OptionID != "" {
		return nil, conflict
	}
	if err := current(r, q); err != nil {
		return nil, err
	}
	o, err := checkOption(r, q, in.OptionID)
	if err != nil {
		return nil, err
	}
	if o.Method == "pickup" {
		var rates tariff
		if err := r.row("select snapshot from tariff_profiles where id=$1", q.Tariff).Scan(&rates); err != nil {
			return nil, err
		}
		costs, err := productionCosts(q.Plan, rates, o.Method)
		if err != nil {
			return nil, invalid
		}
		q.Plan.Costs = &costs
	}
	if o.CustomerAmount > math.MaxInt64-int64(q.Total.Party) {
		return nil, conflict
	}
	if err := r.exec("update quotes set state='superseded' where id=$1", q.ID); err != nil {
		return nil, err
	}
	q.Total.Delivery = pricing.Money(o.CustomerAmount)
	q.Total.Grand = q.Total.Party + q.Total.Delivery
	q.OptionID = o.OptionId
	q.Expires = minTime(q.Expires, time.Unix(o.ValidUntil, 0).UTC())
	return saveQuote(r, q)
}
