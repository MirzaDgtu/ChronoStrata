package shop

import (
	"encoding/json"
	"github.com/google/uuid"
	"maps"
	"slices"
	"time"
)

// Payment already created one job per bed. Assignment consumes an existing
// planned job; it must never multiply the paid quantities.
func assign(r *request) (any, error) {
	in, err := parse[struct {
		OrderID, PrinterID string
		Parts              []part
	}](r)
	if err != nil || len(in.Parts) != 1 {
		return nil, invalid
	}
	o, err := loadOrder(r, in.OrderID)
	if err != nil {
		return nil, err
	}
	if o.State != "queued" && o.State != "in_production" {
		return nil, conflict
	}
	var id string
	err = r.row(`UPDATE production_jobs SET state='assigned' WHERE id=(
 SELECT j.id FROM production_jobs j JOIN production_job_items i ON i.job_id=j.id JOIN printers p ON j.printer_id=p.id
 WHERE j.order_id=$1 AND p.id=$2 AND p.state='active' AND j.state='queued' AND i.part_key=$3 AND i.planned_quantity=$4
 ORDER BY j.bed_number LIMIT 1) RETURNING id`, o.ID, in.PrinterID, in.Parts[0].ID, in.Parts[0].Quantity).Scan(&id)
	return object{"id": id, "state": "assigned"}, err
}

func attempt(r *request) (any, error) {
	in, err := parse[struct {
		State, Reason string
		Parts         []struct {
			PartID          string
			Good, Defective int
		}
	}](r)
	if err != nil {
		return nil, err
	}
	var oid string
	if err = r.row("SELECT order_id FROM production_jobs WHERE id=$1", r.id).Scan(&oid); err != nil {
		return nil, err
	}
	o, err := loadOrder(r, oid)
	if err != nil {
		return nil, err
	}
	if o.State != "queued" && o.State != "in_production" {
		return nil, conflict
	}
	var job, partID, id string
	var remaining int
	err = r.row(`SELECT j.state,i.part_key,i.planned_quantity-coalesce((SELECT sum(x.good_quantity)
 FROM print_attempts t JOIN print_attempt_items x ON x.attempt_id=t.id WHERE t.job_id=j.id AND x.part_key=i.part_key),0)
 FROM production_jobs j JOIN production_job_items i ON i.job_id=j.id WHERE j.id=$1 FOR UPDATE OF j`, r.id).Scan(&job, &partID, &remaining)
	if err != nil {
		return nil, err
	}
	if remaining <= 0 {
		return nil, conflict
	}
	switch in.State {
	case "running":
		if job != "queued" && job != "assigned" && job != "failed" {
			return nil, conflict
		}
		if len(in.Parts) != 0 {
			return nil, invalid
		}
		var available bool
		if err = r.row(`SELECT p.state='active' AND NOT EXISTS(SELECT FROM production_jobs other WHERE other.printer_id=p.id AND other.state='printing')
 FROM printers p JOIN production_jobs j ON j.printer_id=p.id WHERE j.id=$1 FOR UPDATE OF p`, r.id).Scan(&available); err != nil {
			return nil, err
		}
		if !available {
			return nil, conflict
		}
		if job == "failed" {
			if err = consumeReprint(r, o.Quote, partID, remaining); err != nil {
				return nil, err
			}
		}
		if o.State == "queued" {
			if err = notify(r, "printing", o.Email, object{"orderId": oid}); err != nil {
				return nil, err
			}
		}
		if err = r.exec("UPDATE orders SET state='in_production' WHERE id=$1", oid); err != nil {
			return nil, err
		}
		if err = r.exec("UPDATE production_jobs SET state='printing' WHERE id=$1", r.id); err != nil {
			return nil, err
		}
		err = r.row(`INSERT INTO print_attempts(job_id,attempt_number,state,started_at)
 SELECT $1,coalesce(max(attempt_number),0)+1,'running',now() FROM print_attempts WHERE job_id=$1 RETURNING id`, r.id).Scan(&id)
	case "succeeded", "failed":
		if job != "printing" {
			return nil, conflict
		}
		if len(in.Parts) != 1 {
			return nil, invalid
		}
		p := in.Parts[0]
		if p.PartID != partID || p.Good < 0 || p.Good > remaining || p.Defective != remaining-p.Good {
			return nil, invalid
		}
		// A partial batch succeeds as an attempt, but the job still needs a reprint.
		if (in.State == "failed") != (p.Good == 0) || (p.Defective > 0 && r.reason == "") {
			return nil, invalid
		}
		err = r.row("UPDATE print_attempts SET state=$2,reason=$3,ended_at=now() WHERE job_id=$1 AND state='running' RETURNING id", r.id, in.State, r.reason).Scan(&id)
		if err != nil {
			return nil, err
		}
		if err = r.exec(`INSERT INTO print_attempt_items(attempt_id,part_key,good_quantity,defect_quantity)
 VALUES($1,$2,$3,$4)`, id, partID, p.Good, p.Defective); err != nil {
			return nil, err
		}
		state := "completed"
		if p.Defective > 0 {
			state = "failed"
		}
		if err = r.exec("UPDATE production_jobs SET state=$2 WHERE id=$1", r.id, state); err != nil {
			return nil, err
		}
		err = r.exec(`UPDATE orders SET state='quality_control' WHERE id=$1 AND NOT EXISTS(
 SELECT FROM production_jobs WHERE order_id=$1 AND state<>'completed')`, oid)
	default:
		return nil, invalid
	}
	return object{"id": id, "state": in.State}, err
}

func consumeReprint(r *request, quoteID, partID string, remaining int) error {
	var item part
	var unit int64
	if err := r.row(`SELECT i.requirements,(q.output_snapshot->'milligramsPerPiece'->>i.part_key)::bigint
	FROM quote_items i JOIN quotes q ON q.id=i.quote_id WHERE q.id=$1 AND i.part_key=$2`, quoteID, partID).Scan(&item, &unit); err != nil {
		return err
	}
	faces := 0
	if item.Paint != nil {
		faces = len(item.Paint.Faces)
	}
	amounts, err := item.filament(unit, faces)
	if err != nil {
		return err
	}
	for _, spool := range slices.Sorted(maps.Keys(amounts)) {
		amount := amounts[spool] * int64(remaining)
		if amount <= 0 {
			return conflict
		}
		if err := stock(r, spool, amount); err != nil {
			return err
		}
		if err := r.exec("UPDATE spools SET remaining_milligrams=remaining_milligrams-$2 WHERE id=$1", spool, amount); err != nil {
			return err
		}
	}
	return nil
}

func quality(r *request) (any, error) {
	in, err := parse[struct {
		Approved, DimensionsOK, ColorsOK, Packed bool
		Reason                                   string
	}](r)
	if err != nil || r.reason == "" {
		return nil, invalid
	}
	o, err := loadOrder(r, r.id)
	if err != nil {
		return nil, err
	}
	if o.State != "quality_control" {
		return nil, conflict
	}
	if !in.Approved {
		return o, nil
	}
	if !in.DimensionsOK || !in.ColorsOK || !in.Packed {
		return nil, invalid
	}
	var correct bool
	err = r.row(`SELECT NOT EXISTS(SELECT FROM quote_items i WHERE i.quote_id=$1 AND i.quantity<>(
 SELECT coalesce(sum(x.good_quantity),0) FROM production_jobs j JOIN print_attempts t ON t.job_id=j.id
 JOIN print_attempt_items x ON x.attempt_id=t.id WHERE j.order_id=$2 AND x.part_key=i.part_key))`, o.Quote, o.ID).Scan(&correct)
	if err != nil {
		return nil, err
	}
	if !correct {
		return nil, conflict
	}
	if err = r.exec("UPDATE orders SET state='ready_to_ship' WHERE id=$1", o.ID); err != nil {
		return nil, err
	}
	if err := requestFulfillment(r, o); err != nil {
		return nil, err
	}
	if err = notify(r, "ready", o.Email, object{"orderId": o.ID}); err != nil {
		return nil, err
	}
	return loadOrder(r, o.ID)
}

func ship(r *request) (any, error) {
	in, err := parse[struct{ OrderID string }](r)
	if err != nil {
		return nil, err
	}
	o, err := loadOrder(r, in.OrderID)
	if err != nil {
		return nil, err
	}
	if o.State != "ready_to_ship" || o.Logistics {
		return nil, conflict
	}
	var id, state string
	err = r.row(`INSERT INTO shipments(order_id,provider,external_id,state) VALUES($1,'sandbox',$2,'pending')
 ON CONFLICT(order_id) WHERE state<>'cancelled' DO UPDATE SET order_id=excluded.order_id RETURNING id,state`, o.ID, uuid.NewString()).Scan(&id, &state)
	return object{"id": id, "state": state}, err
}
func track(r *request) (any, error) {
	in, err := parse[struct{ Carrier, TrackingNumber string }](r)
	if err != nil || in.TrackingNumber == "" || in.Carrier == "" {
		return nil, invalid
	}
	var oid string
	if err = r.row("SELECT order_id FROM shipments WHERE id=$1 AND state='pending'", r.id).Scan(&oid); err != nil {
		return nil, err
	}
	o, err := loadOrder(r, oid)
	if err != nil {
		return nil, err
	}
	if o.State != "ready_to_ship" || o.Logistics {
		return nil, conflict
	}
	if err = r.exec("UPDATE shipments SET state='in_transit',provider=$2,tracking_number=$3 WHERE id=$1", r.id, in.Carrier, in.TrackingNumber); err != nil {
		return nil, err
	}
	if err = r.exec("UPDATE orders SET state='shipped' WHERE id=$1", oid); err != nil {
		return nil, err
	}
	result := object{"id": r.id, "state": "in_transit"}
	return result, notify(r, "tracking", o.Email, object{"orderId": oid, "carrier": in.Carrier, "trackingNumber": in.TrackingNumber})
}

func delay(r *request) (any, error) {
	in, err := parse[struct {
		ShipAt          time.Time
		Contact, Reason string
	}](r)
	if err != nil || r.reason == "" || in.Contact == "" {
		return nil, invalid
	}
	o, err := loadOrder(r, r.id)
	if err != nil {
		return nil, err
	}
	if !in.ShipAt.After(o.Ship) || (o.State != "queued" && o.State != "in_production" && o.State != "quality_control") {
		return nil, conflict
	}
	if err = r.exec("UPDATE orders SET promised_at=$2 WHERE id=$1", o.ID, in.ShipAt); err != nil {
		return nil, err
	}
	if err = notify(r, "delay", o.Email, object{"orderId": o.ID, "shipAt": in.ShipAt, "contact": in.Contact}); err != nil {
		return nil, err
	}
	return loadOrder(r, o.ID)
}
func delivered(r *request) (any, error) {
	if r.reason == "" {
		return nil, invalid
	}
	var orderID string
	if err := r.row("SELECT order_id FROM shipments WHERE id=$1 AND state='in_transit'", r.id).Scan(&orderID); err != nil {
		return nil, err
	}
	o, err := loadOrder(r, orderID)
	if err != nil {
		return nil, err
	}
	if o.State != "shipped" {
		return nil, conflict
	}
	if err = r.exec("UPDATE shipments SET state='delivered',updated_at=now() WHERE id=$1", r.id); err != nil {
		return nil, err
	}
	return object{"id": r.id, "state": "delivered"}, r.exec("UPDATE orders SET state='completed',updated_at=now() WHERE id=$1", orderID)
}

func dashboard(r *request) (any, error) {
	var data json.RawMessage
	err := r.row(`WITH review AS (
 SELECT p.id,p.order_id FROM payments p JOIN sandbox_charges c ON c.payment_id=p.id
 WHERE c.refunded<c.amount AND (p.state='requires_review' OR (c.paid AND p.state='pending'))
 )
 SELECT jsonb_build_object(
 'role',$1::text,'paymentOrders',(SELECT coalesce(jsonb_object_agg(id,order_id),'{}') FROM review),
 'orders',(SELECT coalesce(jsonb_agg(id),'[]') FROM orders WHERE state NOT IN ('completed','cancelled')),
 'printers',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'state',state) ORDER BY name),'[]') FROM printers),
 'reviews',(SELECT coalesce(jsonb_agg(id),'[]') FROM quotes WHERE state='pending_operator'),
 'payments',(SELECT coalesce(jsonb_agg(id),'[]') FROM review),
 'dead',(SELECT count(*) FROM messages WHERE state='dead'),
 'overdue',(SELECT count(*) FROM messages WHERE state='leased' AND available_at<now()),
 'pendingMail',(SELECT count(*) FROM messages WHERE channel='outbox' AND topic<>'web_push' AND state<>'done'),
 'queue',(SELECT count(*) FROM messages WHERE channel='jobs' AND state IN ('pending','leased')),
 'mail',(SELECT coalesce(jsonb_agg(m.content),'[]') FROM (SELECT content FROM local_mail ORDER BY created_at DESC LIMIT 50) m)
 )`, r.role).Scan(&data)
	return data, err
}
