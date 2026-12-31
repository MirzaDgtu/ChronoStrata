package shop

import (
	"maps"
	"os"
	"slices"
	"time"
)

func stock(r *request, id string, amount int64) error {
	var remaining, held int64
	if err := r.row("SELECT remaining_milligrams FROM spools WHERE id=$1 AND active FOR UPDATE", id).Scan(&remaining); err != nil {
		return err
	}
	if err := r.row(`SELECT coalesce(sum(i.milligrams),0) FROM reservation_items i JOIN reservations b ON b.id=i.reservation_id
 WHERE i.spool_id=$1 AND b.state='active' AND b.expires_at>now()`, id).Scan(&held); err != nil {
		return err
	}
	if remaining-held < amount {
		return conflict
	}
	return nil
}
func current(r *request, q quote) error {
	// loadQuote holds the quote lock. Only reconciliation can rebook a paid order.
	if r.path != "/operator/payments/{id}/reconcile" {
		var used bool
		if err := r.row("SELECT EXISTS(SELECT FROM orders WHERE quote_id=$1)", q.ID).Scan(&used); err != nil {
			return err
		}
		if used {
			return conflict
		}
	}
	var ok bool
	err := r.row(`SELECT v.state='ready' AND NOT EXISTS(SELECT FROM model_versions n WHERE n.model_file_id=v.model_file_id AND n.version>v.version)
 AND $2::uuid=(SELECT id FROM tariff_profiles ORDER BY created_at DESC,id LIMIT 1)
 FROM model_versions v WHERE v.id=$1`, q.Model, q.Tariff).Scan(&ok)
	if err != nil {
		return err
	}
	if !ok || !q.Expires.After(time.Now()) {
		return conflict
	}
	return nil
}
func book(r *request, q quote, until time.Time) (string, error) {
	if q.Pending {
		return "", conflict
	}
	if err := current(r, q); err != nil {
		return "", err
	}
	p := q.Plan
	now := time.Now().UTC()
	if !until.After(now) || until.After(q.Expires) {
		return "", invalid
	}
	until = minTime(until, now.Add(15*time.Minute))
	start := p.Start
	if start.Before(until) {
		start = until
	}
	end := start.Add(time.Duration(p.Seconds) * time.Second)
	if end.Add(2 * time.Hour).After(p.Ship) {
		return "", conflict
	}
	var printer string
	if err := r.row("SELECT id FROM printers WHERE id=$1 AND state='active' FOR UPDATE", p.Printer).Scan(&printer); err != nil {
		return "", err
	}
	if err := r.exec("UPDATE reservations SET state='expired' WHERE state='active' AND expires_at<=now() AND printer_id=$1", printer); err != nil {
		return "", err
	}
	var overlap bool
	if err := r.row(`SELECT EXISTS(SELECT FROM reservations WHERE printer_id=$1 AND state IN ('active','consumed')
 AND starts_at<$3 AND ends_at>$2)`, printer, start, end).Scan(&overlap); err != nil {
		return "", err
	}
	if overlap {
		return "", conflict
	}
	var id string
	if err := r.row(`INSERT INTO reservations(quote_id,printer_id,state,starts_at,ends_at,expires_at)
 VALUES($1,$2,'active',$3,$4,$5) RETURNING id`, q.ID, printer, start, end, until).Scan(&id); err != nil {
		return "", err
	}
	for _, spool := range slices.Sorted(maps.Keys(p.Materials)) {
		mg := p.Materials[spool]
		if err := stock(r, spool, mg); err != nil {
			return "", err
		}
		if err := r.exec("INSERT INTO reservation_items(reservation_id,spool_id,milligrams) VALUES($1,$2,$3)", id, spool, mg); err != nil {
			return "", err
		}
	}
	return id, nil
}
func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}
func accepting() bool { return os.Getenv("PAUSE_ORDERS") != "1" }
func reserve(r *request) (any, error) {
	if !accepting() {
		return nil, unavailable
	}
	in, err := parse[struct {
		QuoteVersionID string
		ExpiresAt      time.Time
		Slots          []struct {
			PrinterID, SpoolID string
			StartsAt, EndsAt   time.Time
			Milligrams         int64
		}
	}](r)
	if err != nil {
		return nil, err
	}
	q, err := loadQuote(r, in.QuoteVersionID)
	if err != nil {
		return nil, err
	}
	if (q.State != "offered" && q.State != "accepted") || len(in.Slots) != len(q.Plan.Materials) {
		return nil, conflict
	}
	seen := map[string]bool{}
	for _, slot := range in.Slots {
		if seen[slot.SpoolID] || slot.PrinterID != q.Plan.Printer || slot.Milligrams <= 0 || slot.Milligrams != q.Plan.Materials[slot.SpoolID] ||
			!slot.StartsAt.Equal(q.Plan.Start) || !slot.EndsAt.Equal(q.Plan.Start.Add(time.Duration(q.Plan.Seconds)*time.Second)) {
			return nil, invalid
		}
		seen[slot.SpoolID] = true
	}
	id, err := book(r, q, in.ExpiresAt)
	return object{"id": id, "state": "active"}, err
}
func release(r *request) (any, error) {
	if r.reason == "" {
		return nil, invalid
	}
	var id string
	err := r.row("UPDATE reservations SET state='released' WHERE id=$1 AND state='active' RETURNING id", r.id).Scan(&id)
	return object{"id": id, "state": "released"}, err
}
func accept(r *request) (any, error) {
	if !accepting() {
		return nil, unavailable
	}
	in, err := parse[struct{ ReservationID string }](r)
	if err != nil {
		return nil, err
	}
	q, err := loadQuote(r, r.id)
	if err != nil {
		return nil, err
	}
	if q.Pending || q.State != "offered" && q.State != "accepted" {
		return nil, conflict
	}
	if err = current(r, q); err != nil {
		return nil, err
	}
	if in.ReservationID != "" && q.Reservation != in.ReservationID {
		return nil, conflict
	}
	if q.Reservation == "" {
		q.Reservation, err = book(r, q, q.Expires)
		if err != nil {
			return nil, err
		}
	}
	q.State = "accepted"
	return q, r.exec("UPDATE quotes SET state='accepted' WHERE id=$1", q.ID)
}
