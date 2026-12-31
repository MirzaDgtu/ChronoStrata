package shop

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/google/uuid"
)

type order struct {
	Logistics    bool            `json:"-"`
	Shipments    json.RawMessage `json:"shipments,omitempty"`
	Fulfillment  string          `json:"fulfillmentState,omitempty"`
	Shipment     string          `json:"shipmentId,omitempty"`
	PaymentURL   string          `json:"paymentUrl,omitempty"`
	ID           string          `json:"id"`
	Quote        string          `json:"quoteVersionId"`
	State        string          `json:"state"`
	Total        total           `json:"total"`
	Payment      string          `json:"paymentId"`
	PaymentState string          `json:"paymentState"`
	Refunded     int64           `json:"refunded"`
	Ship         time.Time       `json:"shipAt"`
	Tracking     string          `json:"trackingNumber,omitempty"`
	Carrier      string          `json:"carrier,omitempty"`
	Jobs         json.RawMessage `json:"jobs,omitempty"`
	History      json.RawMessage `json:"history"`
	Recipient    string          `json:"recipient"`
	Address      string          `json:"deliveryAddress"`
	Email        string          `json:"email"`
}

func loadOrder(r *request, id string) (order, error) {
	var o order
	err := r.row(`SELECT o.delivery_snapshot is not null,o.id,o.quote_id,o.state,o.currency,o.party_price,o.delivery_price,o.grand_total,
 p.id,p.state,c.refunded,o.promised_at,coalesce(s.tracking_number,''),coalesce(s.provider,''),coalesce(s.id::text,''),
 o.recipient,o.address,q.input_snapshot->>'email',
 (SELECT coalesce(jsonb_agg(jsonb_build_object('state',to_state,'at',created_at) ORDER BY created_at),'[]')
 FROM state_events WHERE entity_kind='order' AND entity_id=o.id),
 (SELECT coalesce(jsonb_agg(jsonb_build_object('id',j.id,'printerId',j.printer_id,'state',j.state,
 'attempts',(SELECT coalesce(jsonb_agg(jsonb_build_object('state',t.state,'at',t.started_at,'reason',coalesce(t.reason,''),'good',coalesce(a.good_quantity,0),'defective',coalesce(a.defect_quantity,0)) ORDER BY attempt_number),'[]') FROM print_attempts t LEFT JOIN print_attempt_items a ON a.attempt_id=t.id WHERE t.job_id=j.id),
 'parts',(SELECT jsonb_agg(jsonb_build_object('partId',i.part_key,'quantity',i.planned_quantity,
 'good',coalesce((SELECT sum(a.good_quantity) FROM print_attempts t JOIN print_attempt_items a ON a.attempt_id=t.id WHERE t.job_id=j.id AND a.part_key=i.part_key),0)))
 FROM production_job_items i WHERE i.job_id=j.id)) ORDER BY j.bed_number),'[]') FROM production_jobs j WHERE j.order_id=o.id)
 FROM orders o JOIN quotes q ON q.id=o.quote_id JOIN model_versions v ON v.id=q.model_version_id
 JOIN model_files f ON f.id=v.model_file_id JOIN payments p ON p.order_id=o.id JOIN sandbox_charges c ON c.payment_id=p.id
 LEFT JOIN shipments s ON s.order_id=o.id AND s.state<>'cancelled'
 WHERE o.id=$1 AND ($2 OR f.owner_id=$3) FOR UPDATE OF o`, id, r.role != "guest", optionalID(r.user)).Scan(&o.Logistics, &o.ID, &o.Quote, &o.State, &o.Total.Currency, &o.Total.Party, &o.Total.Delivery, &o.Total.Grand, &o.Payment, &o.PaymentState, &o.Refunded, &o.Ship, &o.Tracking, &o.Carrier, &o.Shipment, &o.Recipient, &o.Address, &o.Email, &o.History, &o.Jobs)
	if err == nil && o.Logistics {
		err = r.row(`select jsonb_agg(jsonb_build_object('shipmentId',shipment_id,'state',state,'revision',revision,'quantities',quantities,'kind',kind,'claimId',claim_id,'originalShipmentId',original_shipment_id) order by shipment_id),
 case when bool_and(state='delivered') filter(where kind in ('outbound','replacement') and state<>'cancelled') then 'delivered' when bool_or(state='pending') filter(where kind in ('outbound','replacement') and state<>'cancelled') then 'pending' else coalesce(min(state) filter(where kind in ('outbound','replacement') and state<>'cancelled' and state<>'delivered'),'') end from order_shipments where order_id=$1`, id).Scan(&o.Shipments, &o.Fulfillment)
	}
	if r.role == "guest" {
		o.Jobs = nil
		if err == nil && o.State == "awaiting_payment" {
			err = r.row("SELECT '/api/v1/sandbox/pay#'||provider_payment_id FROM payments WHERE id=$1", o.Payment).Scan(&o.PaymentURL)
		}
	}
	return o, err
}
func optionalID(id string) any {
	if id == "" {
		return nil
	}
	return id
}
func readOrder(r *request) (any, error) { return loadOrder(r, r.id) }

func listOrders(r *request) (any, error) {
	var ids []string
	err := r.row(`SELECT ARRAY(SELECT o.id::text FROM orders o JOIN quotes q ON q.id=o.quote_id
	JOIN model_versions v ON v.id=q.model_version_id JOIN model_files f ON f.id=v.model_file_id
	WHERE f.owner_id=$1 ORDER BY o.created_at DESC)`, r.user).Scan(&ids)
	if err != nil {
		return nil, err
	}
	var quotes, models []string
	var email *string
	err = r.row(`SELECT ARRAY(SELECT q.id::text FROM quotes q JOIN model_versions v ON v.id=q.model_version_id JOIN model_files f ON f.id=v.model_file_id WHERE f.owner_id=$1 ORDER BY q.created_at DESC),ARRAY(SELECT id::text FROM model_files WHERE owner_id=$1 ORDER BY created_at DESC),
 (SELECT email FROM customer_accounts WHERE principal_id=$1)`, r.user).Scan(&quotes, &models, &email)
	result := object{"orders": ids, "quotes": quotes, "models": models}
	if email != nil {
		result["email"] = *email
	}
	return result, err
}

func checkout(r *request) (any, error) {
	var blocked bool
	if err := r.row("SELECT EXISTS(SELECT 1 FROM customer_accounts WHERE principal_id=$1 AND verified_at IS NULL)", r.user).Scan(&blocked); err != nil {
		return nil, err
	}
	if blocked {
		return nil, unverified
	}
	if !accepting() {
		return nil, unavailable
	}
	in, err := parse[struct {
		QuoteVersionID, DeliveryAddress, Recipient, OptionID string
		ConfirmedTotal                                       total
	}](r)
	if err != nil || strings.TrimSpace(in.Recipient) == "" {
		return nil, invalid
	}
	q, err := loadQuote(r, in.QuoteVersionID)
	if err != nil {
		return nil, err
	}
	if err = current(r, q); err != nil {
		return nil, err
	}
	if q.State != "accepted" || q.Reservation == "" || in.ConfirmedTotal != q.Total {
		return nil, conflict
	}
	if q.Mode == logisticsMode {
		if q.OptionID == "" || q.OptionID != in.OptionID {
			return nil, conflict
		}
		o, err := checkOption(r, q, in.OptionID)
		if err != nil {
			return nil, err
		}
		if in.DeliveryAddress != r.delivery.input.Destination || int64(q.Total.Delivery) != o.CustomerAmount {
			return nil, conflict
		}
	} else if strings.TrimSpace(in.DeliveryAddress) == "" || in.OptionID != "" {
		return nil, invalid
	}
	var active string
	if err = r.row("SELECT id FROM reservations WHERE id=$1 AND state='active' AND expires_at>clock_timestamp() FOR UPDATE", q.Reservation).Scan(&active); err != nil {
		return nil, err
	}
	var id, pid string
	err = r.row(`INSERT INTO orders(quote_id,state,currency,party_price,delivery_price,grand_total,recipient,address,promised_at)
 VALUES($1,'awaiting_payment',$2,$3,$4,$5,$6,$7,$8) RETURNING id`, q.ID, q.Total.Currency, q.Total.Party, q.Total.Delivery, q.Total.Grand, in.Recipient, in.DeliveryAddress, q.Plan.Ship).Scan(&id)
	if err != nil {
		return nil, err
	}
	if q.Mode == logisticsMode {
		if err := r.exec("update orders set delivery_snapshot=(select snapshot from delivery_choices where option_id=$2) where id=$1", id, q.OptionID); err != nil {
			return nil, err
		}
	}
	err = r.row(`INSERT INTO payments(order_id,provider,provider_payment_id,state,amount,currency)
 VALUES($1,'sandbox',$2,'pending',$3,$4) RETURNING id`, id, uuid.NewString(), q.Total.Grand, q.Total.Currency).Scan(&pid)
	if err != nil {
		return nil, err
	}
	if err = r.exec("INSERT INTO sandbox_charges(payment_id,order_id,amount,currency) VALUES($1,$2,$3,$4)", pid, id, q.Total.Grand, q.Total.Currency); err != nil {
		return nil, err
	}
	return loadOrder(r, id)
}

func cancel(r *request) (any, error) {
	if r.reason == "" {
		return nil, invalid
	}
	o, err := loadOrder(r, r.id)
	if err != nil {
		return nil, err
	}
	if o.State != "awaiting_payment" && o.State != "queued" {
		return nil, conflict
	}
	if err = cancelOrder(r, o); err != nil {
		return nil, err
	}
	return loadOrder(r, o.ID)
}
func cancelOrder(r *request, o order) error {
	// A provider may have captured funds before its notification arrived.
	if o.PaymentState == "pending" {
		var paid bool
		if err := r.row("SELECT paid FROM sandbox_charges WHERE payment_id=$1 AND order_id=$2 AND amount=$3 AND currency=$4 FOR UPDATE", o.Payment, o.ID, o.Total.Grand, o.Total.Currency).Scan(&paid); err != nil {
			return err
		}
		if paid {
			o.PaymentState = "succeeded"
			if err := r.exec("UPDATE payments SET state='succeeded' WHERE id=$1", o.Payment); err != nil {
				return err
			}
		}
	}
	if o.State == "queued" {
		if err := r.exec(`UPDATE spools s SET remaining_milligrams=s.remaining_milligrams+i.milligrams
 FROM reservation_items i JOIN reservations b ON b.id=i.reservation_id WHERE i.spool_id=s.id AND b.quote_id=$1 AND b.state='consumed'`, o.Quote); err != nil {
			return err
		}
		if err := r.exec("UPDATE production_jobs SET state='cancelled' WHERE order_id=$1", o.ID); err != nil {
			return err
		}
	}
	if o.PaymentState == "succeeded" || o.PaymentState == "requires_review" {
		if _, err := issueRefund(r, o, int64(o.Total.Grand)-o.Refunded); err != nil {
			return err
		}
	} else if err := r.exec("UPDATE payments SET state='cancelled' WHERE id=$1", o.Payment); err != nil {
		return err
	}
	if err := r.exec("UPDATE reservations SET state='released' WHERE quote_id=$1 AND state IN ('active','consumed')", o.Quote); err != nil {
		return err
	}
	return r.exec("UPDATE orders SET state='cancelled',updated_at=now() WHERE id=$1", o.ID)
}
