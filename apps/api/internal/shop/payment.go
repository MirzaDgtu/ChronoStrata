package shop

import (
	"github.com/MirzaDgtu/ChronoStrata/internal/pricing"
	"github.com/google/uuid"
	"time"
)

type event struct {
	EventID, PaymentID, OrderID, State, Currency string
	Amount                                       pricing.Money
}

func paymentOrder(r *request, id string) (order, error) {
	var oid string
	err := r.row("SELECT order_id FROM payments WHERE id=$1", id).Scan(&oid)
	if err != nil {
		return order{}, err
	}
	return loadOrder(r, oid)
}

// Only the local simulator can mark the independent charge ledger paid.
// A redirect, webhook body or reconciliation request cannot do so.
func pay(r *request) (any, error) {
	var deferEvent bool
	if len(r.body) > 0 {
		in, err := parse[struct{ DeferWebhook bool }](r)
		if err != nil {
			return nil, err
		}
		deferEvent = in.DeferWebhook
	}
	o, err := paymentOrder(r, r.id)
	if err != nil {
		return nil, err
	}
	if o.State != "awaiting_payment" && o.PaymentState != "succeeded" {
		return nil, conflict
	}
	var paid bool
	if err := r.row("select paid from sandbox_charges where payment_id=$1 for update", o.Payment).Scan(&paid); err != nil {
		return nil, err
	}
	if !paid {
		q, err := loadQuote(r, o.Quote)
		if err != nil {
			return nil, err
		}
		if q.Mode == logisticsMode {
			if q.Plan.Costs == nil || q.Total.Party < q.Plan.Costs.PartyPrice {
				return nil, conflict
			}
			var ok bool
			if err := r.row("select $1::uuid=(select id from tariff_profiles order by created_at desc,id limit 1)", q.Tariff).Scan(&ok); err != nil {
				return nil, err
			}
			if !ok || q.Reservation == "" || !q.Expires.After(time.Now()) || q.Total != o.Total {
				return nil, conflict
			}
			if _, err := checkOption(r, q, q.OptionID); err != nil {
				return nil, err
			}
			if err := r.row(`select exists(select from reservations where id=$1 and quote_id=$2 and state='active'
 and expires_at>clock_timestamp() for update)`, q.Reservation, q.ID).Scan(&ok); err != nil {
				return nil, err
			}
			if !ok || !q.Expires.After(time.Now()) {
				return nil, conflict
			}
		}
		if err = r.exec("UPDATE sandbox_charges SET paid=true WHERE payment_id=$1", o.Payment); err != nil {
			return nil, err
		}
	}
	if deferEvent {
		return object{"id": o.Payment, "state": o.PaymentState}, nil
	}
	return settle(r, o, false)
}

func webhook(r *request) (any, error) {
	e, err := parse[event](r)
	if err != nil || e.EventID == "" || e.State != "succeeded" {
		return nil, invalid
	}
	o, err := paymentOrder(r, e.PaymentID)
	if err != nil {
		return nil, err
	}
	if e.Amount != o.Total.Grand || e.Currency != o.Total.Currency || e.OrderID != o.ID {
		return nil, conflict
	}
	var previous string
	err = r.row(`INSERT INTO sandbox_events(event_id,payment_id) VALUES($1,$2)
 ON CONFLICT(event_id) DO UPDATE SET event_id=excluded.event_id RETURNING payment_id`, e.EventID, o.Payment).Scan(&previous)
	if err != nil {
		return nil, err
	}
	if previous != o.Payment {
		return nil, conflict
	}
	return settle(r, o, false)
}
func reconcile(r *request) (any, error) {
	in, err := parse[struct{ Action, Reason string }](r)
	if err != nil || r.reason == "" {
		return nil, invalid
	}
	o, err := paymentOrder(r, r.id)
	if err != nil {
		return nil, err
	}
	switch in.Action {
	case "refund":
		if o.State != "manual_review" && o.State != "queued" {
			return nil, conflict
		}
		if err = cancelOrder(r, o); err != nil {
			return nil, err
		}
		return object{"id": o.Payment, "state": o.PaymentState}, nil
	case "reserve_again":
		if o.State != "manual_review" {
			return nil, conflict
		}
		q, err := loadQuote(r, o.Quote)
		if err != nil {
			return nil, err
		}
		if q.Reservation == "" {
			q.Expires = time.Now().Add(15 * time.Minute)
			if _, err = book(r, q, q.Expires); err != nil {
				return nil, err
			}
		}
		return settle(r, o, true)
	case "check":
		return settle(r, o, false)
	default:
		return nil, invalid
	}
}

func settle(r *request, o order, rebooked bool) (any, error) {
	var paid bool
	if err := r.row(`SELECT paid AND order_id=$2 AND amount=$3 AND currency=$4 FROM sandbox_charges
 WHERE payment_id=$1 FOR UPDATE`, o.Payment, o.ID, o.Total.Grand, o.Total.Currency).Scan(&paid); err != nil {
		return nil, err
	}
	if !paid {
		return nil, conflict
	}
	result := object{"id": o.Payment, "state": o.PaymentState}
	if o.PaymentState == "succeeded" || o.Refunded > 0 || (o.PaymentState == "requires_review" && !rebooked) {
		return result, nil
	}
	q, err := loadQuote(r, o.Quote)
	if err != nil {
		return nil, err
	}
	tag, err := r.tx.Exec(r.ctx, `UPDATE reservations SET state='consumed'
 WHERE quote_id=$1 AND state='active' AND expires_at>clock_timestamp() AND $2`, o.Quote, o.State == "awaiting_payment" || rebooked)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() != 1 {
		if err = r.exec("UPDATE orders SET state='manual_review' WHERE id=$1", o.ID); err != nil {
			return nil, err
		}
		result["state"] = "requires_review"
		return result, r.exec("UPDATE payments SET state='requires_review' WHERE id=$1", o.Payment)
	}
	tag, err = r.tx.Exec(r.ctx, `UPDATE spools s SET remaining_milligrams=s.remaining_milligrams-i.milligrams
 FROM reservation_items i JOIN reservations b ON b.id=i.reservation_id
 WHERE b.quote_id=$1 AND b.state='consumed' AND s.id=i.spool_id AND s.active AND s.remaining_milligrams>=i.milligrams`, o.Quote)
	if err != nil {
		return nil, err
	}
	if int(tag.RowsAffected()) != len(q.Plan.Materials) || len(q.Plan.Beds) == 0 {
		return nil, conflict
	}
	if err = r.exec("UPDATE payments SET state='succeeded',updated_at=now() WHERE id=$1", o.Payment); err != nil {
		return nil, err
	}
	if err = r.exec("UPDATE orders SET state='queued',updated_at=now() WHERE id=$1", o.ID); err != nil {
		return nil, err
	}
	for n, bed := range q.Plan.Beds {
		if err = r.exec(`WITH job AS (INSERT INTO production_jobs(order_id,printer_id,state,bed_number)
 VALUES($1,$2,'queued',$3) RETURNING id)
 INSERT INTO production_job_items(job_id,part_key,planned_quantity) SELECT id,$4,$5 FROM job`, o.ID, q.Plan.Printer, n+1, bed.ID, bed.Quantity); err != nil {
			return nil, err
		}
	}
	result["state"] = "succeeded"
	return result, notify(r, "paid", o.Email, object{"orderId": o.ID, "total": o.Total})
}

func refund(r *request) (any, error) {
	in, err := parse[struct {
		Amount           int64
		Currency, Reason string
	}](r)
	if err != nil || r.reason == "" || in.Amount <= 0 {
		return nil, invalid
	}
	o, err := paymentOrder(r, r.id)
	if err != nil {
		return nil, err
	}
	if in.Currency != o.Total.Currency || o.PaymentState != "succeeded" || (o.State != "shipped" && o.State != "completed") {
		return nil, conflict
	}
	return issueRefund(r, o, in.Amount)
}
func issueRefund(r *request, o order, amount int64) (any, error) {
	if amount <= 0 {
		return nil, conflict
	}
	tag, err := r.tx.Exec(r.ctx, "UPDATE sandbox_charges SET refunded=refunded+$2 WHERE payment_id=$1 AND paid AND amount-refunded>=$2", o.Payment, amount)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() != 1 {
		return nil, conflict
	}
	var id string
	err = r.row(`INSERT INTO refunds(payment_id,provider_refund_id,state,amount,currency)
 VALUES($1,$2,'succeeded',$3,$4) RETURNING id`, o.Payment, uuid.NewString(), amount, o.Total.Currency).Scan(&id)
	return object{"id": id, "state": "succeeded"}, err
}
