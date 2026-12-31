package access

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/MirzaDgtu/ChronoStrata/internal/httpapi"
	"github.com/MirzaDgtu/ChronoStrata/internal/shop"
	"github.com/google/uuid"
)

func TestPreviewOnlyModelCannotBeConfirmedOrQuoted(t *testing.T) {
	t.Setenv("PILOT_MODE", "test")
	for _, state := range []string{"awaiting_confirmation", "ready"} {
		t.Run(state, func(t *testing.T) {
			s, call := setup(t)
			guest := call("POST", "/guest/sessions", "", "guest", "", 201)["token"].(string)
			part := uuid.NewString()
			metadata := fmt.Sprintf(`{"warnings":["3mf_paint_ignored","3mf_preview_only"],"parts":[{"partId":%q,"sizeMm":[45,45,10]}]}`, part)
			var model, version string
			err := s.db.QueryRow(t.Context(), `WITH f AS (INSERT INTO model_files(owner_id)
 SELECT principal_id FROM access_sessions WHERE token_hash=$1 RETURNING id)
 INSERT INTO model_versions(model_file_id,version,state,storage_key,metadata)
 SELECT id,1,$2,'fixture',$3 FROM f RETURNING model_file_id,id`, digest(guest), state, metadata).Scan(&model, &version)
			if err != nil {
				t.Fatal(err)
			}
			call("POST", "/model-versions/"+version+"/confirm", guest, uuid.NewString(), "", 409)
			if got := call("GET", "/models/"+model, guest, "", "", 200)["state"]; got != state {
				t.Fatalf("state changed to %v", got)
			}
			input := fmt.Sprintf(`{"modelVersionId":%q,"parts":[{"partId":%q,"quantity":1,"spoolId":%q}],"email":"client@example.test"}`, version, part, uuid.NewString())
			call("POST", "/quotes", guest, uuid.NewString(), input, 409)
		})
	}
}

func TestOrderLifecycle(t *testing.T) {
	for _, scenario := range []string{"paint", "revision", "reject", "production", "defects", "late", "webhook", "rollback", "overlap", "cancel", "reservation", "reconcile", "missing_event_cancel", "shortage", "stale", "replace", "pause", "expired"} {
		t.Run(scenario, func(t *testing.T) { runOrder(t, scenario) })
	}
}
func runOrder(t *testing.T, scenario string) {
	t.Setenv("PILOT_MODE", "test")
	s, call := setup(t)
	guest := call("POST", "/guest/sessions", "", "1", "", 201)["token"].(string)
	other := call("POST", "/guest/sessions", "", "2", "", 201)["token"].(string)
	op := call("POST", "/operator/sessions", "", "3", `{"email":"admin@example.org","password":"unique-test-credential"}`, 201)["token"].(string)
	post := func(path, token string, body any, status int) map[string]any {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		return call("POST", path, token, uuid.NewString(), string(b), status)
	}
	admin := func(path string, body any) string { return post("/operator/"+path, op, body, 201)["id"].(string) }
	printer := admin("printers", map[string]any{"name": "pilot", "x": 100, "y": 100, "z": 100, "nozzle": 0.4})
	admin("profiles", map[string]any{"printerId": printer, "name": "test-pla", "material": "PLA", "nozzle": 0.4})
	spool := admin("spools", map[string]any{"material": "PLA", "color": "black", "milligrams": 1000000})
	machineRate := 10000
	if strings.HasPrefix(scenario, "delivery") && scenario != "delivery-loss" {
		machineRate = 3000
	}
	packaging := 500
	if scenario == "delivery-packaging-loss" || scenario == "delivery-courier" {
		packaging = 30000
	}
	tariff := admin("tariffs", map[string]any{"currency": "RUB", "pricePerKilogram": 100000, "machineHourlyRate": machineRate, "laborHourlyRate": 12000, "packaging": packaging, "minimumPartyPrice": 1000, "fixedPaymentFee": 0, "defectBasisPoints": 100, "marginBasisPoints": 1000, "paymentBasisPoints": 0, "taxBasisPoints": 0})
	part := uuid.NewString()
	var version string
	ctx := t.Context()
	err := s.db.QueryRow(ctx, `WITH f AS (INSERT INTO model_files(owner_id) SELECT principal_id FROM access_sessions WHERE token_hash=$1 RETURNING id)
 INSERT INTO model_versions(model_file_id,version,state,storage_key,metadata)
 SELECT id,1,'awaiting_confirmation','fixture',$2 FROM f RETURNING id`, digest(guest), fmt.Sprintf(`{"parts":[{"partId":"%s","sizeMm":[45,45,10]}]}`, part)).Scan(&version)
	if err != nil {
		t.Fatal(err)
	}
	confirm := "/model-versions/" + version + "/confirm"
	call("POST", confirm, other, "x", "", 404)
	call("POST", confirm, guest, "x", "", 200)
	parts := []map[string]any{{"partId": part, "quantity": 6, "spoolId": spool}}
	if scenario == "delivery-split" {
		parts[0]["quantity"] = 3
	}
	var ink string
	if scenario == "paint" {
		ink = admin("spools", map[string]any{"material": "PLA", "color": "blue", "milligrams": 1000000})
		if _, err = s.db.Exec(ctx, `UPDATE model_versions SET metadata=jsonb_set(metadata,'{parts,0,count}','12') || '{"positions":[0,0,0,45,0,0,0,45,0,0,0,0,0,0,10,45,0,0,0,0,0,0,45,0,0,0,10,45,0,0,0,0,10,0,45,0]}' WHERE id=$1`, version); err != nil {
			t.Fatal(err)
		}
		parts[0]["paint"] = map[string]any{"spools": []string{ink}, "faces": []byte{0, 1, 0, 1}}
	}
	input := map[string]any{"modelVersionId": version, "parts": parts, "email": "client@example.test"}
	post("/quotes", other, input, 404)
	quote := post("/quotes", guest, input, 202)
	q := quote["id"].(string)
	call("GET", "/quotes/"+q, other, "", "", 404)
	if scenario == "reject" {
		if call("GET", "/quotes/"+q, guest, "", "", 200)["geometry"] == nil {
			t.Fatal("missing snapshot")
		}
		post("/operator/quotes/"+q+"/reject", guest, map[string]string{"reason": "size"}, 403)
		post("/operator/quotes/"+q+"/reject", op, map[string]string{"reason": "size"}, 200)
		if call("GET", "/quotes/"+q, guest, "", "", 200)["plan"].(map[string]any)["rejection"] != "size" {
			t.Fatal("missing reason")
		}
		post("/quote-versions/"+q+"/accept", guest, map[string]any{}, 409)
		return
	}
	review := map[string]any{"tariffProfileId": tariff, "total": quote["total"], "expiresAt": time.Now().Add(time.Hour), "reason": "test"}
	logisticsOrder := strings.HasPrefix(scenario, "delivery")
	if logisticsOrder {
		if quote["deliveryPending"] != true {
			t.Fatal("expected pending delivery")
		}
		review["total"] = map[string]any{"partyPrice": 20000, "delivery": 0, "grandTotal": 20000, "currency": "RUB"}
	}
	post("/operator/quotes/"+q+"/review", op, review, 200)
	var option string
	if logisticsOrder {
		t.Setenv("DELIVERY_MODE", "legacy")
		post("/quote-versions/"+q+"/accept", guest, map[string]any{}, 409)
		route := "/quotes/" + q
		params := map[string]any{"method": "pickup"}
		if scenario == "delivery-split" {
			params["split"] = true
		}
		if scenario == "delivery-courier" {
			params = map[string]any{"method": "courier", "deliveryAddress": "test/1"}
		}
		options := post(route+"/delivery-options", guest, params, 200)
		option = options["options"].([]any)[0].(map[string]any)["optionId"].(string)
		selectPath := route + "/delivery-selection"
		post(selectPath, other, map[string]string{"optionId": option}, 404)
		post(selectPath, guest, map[string]string{"optionId": "foreign"}, 409)
		selected := post(selectPath, guest, map[string]string{"optionId": option}, 201)
		q = selected["id"].(string)
		if selected["id"] == quote["id"] || selected["deliveryPending"] == true {
			t.Fatal("missing new version")
		}
		delivery := 0
		if scenario == "delivery-courier" {
			delivery = 25500
		}
		if !reflect.DeepEqual(selected["total"], map[string]any{"partyPrice": float64(20000), "delivery": float64(delivery), "grandTotal": float64(20000 + delivery), "currency": "RUB"}) {
			t.Fatal(selected["total"])
		}
	}
	if scenario == "revision" {
		next := post("/operator/quotes/"+q+"/versions", op, review, 201)
		old := call("GET", "/quotes/"+q, guest, "", "", 200)
		if old["state"] != "superseded" || old["plan"].(map[string]any)["successor"] != next["id"] {
			t.Fatal("missing successor")
		}
		post("/quote-versions/"+q+"/accept", guest, map[string]any{}, 409)
		if _, err := s.db.Exec(ctx, "UPDATE spools SET color='red'"); err != nil {
			t.Fatal(err)
		}
		fresh := call("GET", "/quotes/"+next["id"].(string), guest, "", "", 200)
		if fresh["plan"].(map[string]any)["colors"].(map[string]any)[spool] != "PLA · black" || fresh["machine"] != nil {
			t.Fatal("snapshot or scope")
		}
		if len(call("GET", "/orders", guest, "", "", 200)["quotes"].([]any)) != 2 || len(call("GET", "/orders", other, "", "", 200)["quotes"].([]any)) != 0 {
			t.Fatal("quote list isolation")
		}
		if fresh["plan"].(map[string]any)["previousTotal"] == nil {
			t.Fatal("missing previous total")
		}
		return
	}
	switch scenario {
	case "stale", "replace", "expired":
		query := map[string]string{
			"stale":   "INSERT INTO tariff_profiles(version,currency,snapshot) VALUES('replacement','RUB','{}')",
			"replace": "INSERT INTO model_versions(model_file_id,version,state,storage_key) SELECT model_file_id,2,'uploaded','replacement' FROM model_versions",
			"expired": "UPDATE quotes SET expires_at=now()",
		}[scenario]
		if _, err := s.db.Exec(ctx, query); err != nil {
			t.Fatal(err)
		}
		post("/quote-versions/"+q+"/accept", guest, map[string]any{}, 409)
		return
	case "pause":
		t.Setenv("PAUSE_ORDERS", "1")
		post("/quote-versions/"+q+"/accept", guest, map[string]any{}, 503)
		return
	}
	if scenario == "reservation" {
		p := quote["plan"].(map[string]any)
		start, err := time.Parse(time.RFC3339Nano, p["startsAt"].(string))
		if err != nil {
			t.Fatal(err)
		}
		slot := map[string]any{"printerId": printer, "spoolId": spool, "milligrams": p["milligrams"].(map[string]any)[spool], "startsAt": start, "endsAt": start.Add(time.Duration(p["seconds"].(float64)) * time.Second)}
		r := post("/operator/reservations", op, map[string]any{"quoteVersionId": q, "expiresAt": time.Now().Add(time.Minute), "slots": []any{slot}}, 201)
		post("/operator/reservations/"+r["id"].(string)+"/release", op, map[string]any{"reason": "retry"}, 200)
	}
	if scenario == "overlap" {
		second := post("/quotes", guest, input, 202)["id"].(string)
		post("/operator/quotes/"+second+"/review", op, review, 200)
		post("/quote-versions/"+q+"/accept", guest, map[string]any{}, 200)
		post("/quote-versions/"+second+"/accept", guest, map[string]any{}, 409)
		return
	}
	offer := post("/quote-versions/"+q+"/accept", guest, map[string]any{}, 200)
	body := map[string]any{"quoteVersionId": q, "recipient": "Test", "deliveryAddress": "Test street", "confirmedTotal": offer["total"]}
	post("/checkout", guest, map[string]any{"quoteVersionId": q, "recipient": "Test", "deliveryAddress": "Test", "confirmedTotal": map[string]any{"currency": "RUB", "grandTotal": 1}}, 409)
	if logisticsOrder {
		body["optionId"] = option
		post("/checkout", guest, body, 409)
		delete(body, "deliveryAddress")
		if scenario == "delivery-courier" {
			body["deliveryAddress"] = "test/1"
		}
	}
	checkout, _ := json.Marshal(body)
	if scenario == "paint" {
		guest = call("POST", "/customer/register", guest, "buyer", `{"email":"buyer@example.test","password":"password"}`, 201)["token"].(string)
		call("POST", "/checkout", guest, "blocked", string(checkout), 403)
		call("POST", "/customer/verify", guest, "verify", `{"code":"`+proof(t, s, "verify")+`"}`, 204)
	}
	order := call("POST", "/checkout", guest, "checkout", string(checkout), 201)
	id := order["id"].(string)
	if scenario == "production" {
		const credentials = `{"email":"buyer@example.org","password":"customer-secret"}`
		current := call("POST", "/customer/register", guest, "register", credentials, 201)["token"].(string)
		call("DELETE", "/guest/sessions", current, "", "", 204)
		guest = call("POST", "/customer/sessions", "", "return", credentials, 201)["token"].(string)
		settings := shop.DefaultSettings()
		settings["printing"] = shop.Channels{App: true}
		raw, err := json.Marshal(settings)
		if err != nil {
			t.Fatal(err)
		}
		call("PUT", "/customer/notifications", guest, "", string(raw), 204)
		call("GET", "/orders/"+id, guest, "", "", 200)
		if len(call("GET", "/orders", guest, "", "", 200)["orders"].([]any)) != 1 || len(call("GET", "/orders", other, "", "", 200)["orders"].([]any)) != 0 {
			t.Fatal("order list isolation")
		}
		call("GET", "/operator/orders/"+id+"/model", guest, "", "", 403)
		call("GET", "/operator/orders/"+id+"/model", op, "", "", 404)
	}
	if call("POST", "/checkout", guest, "checkout", string(checkout), 201)["id"] != id {
		t.Fatal("duplicate order")
	}
	call("GET", "/orders/"+id, other, "", "", 404)
	pay := "/sandbox/payments/" + order["paymentId"].(string)
	call("POST", pay, other, "unauthorized", "", 404)
	pid := order["paymentId"].(string)
	reconcile := "/operator/payments/" + pid + "/reconcile"
	sql := func(query string, args ...any) {
		t.Helper()
		if _, err := s.db.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	inspect := func() map[string]any { return call("GET", "/operator/orders/"+id, op, "", "", 200) }
	if logisticsOrder {
		var count int
		if err := s.db.QueryRow(ctx, "select count(*) from payments").Scan(&count); err != nil || count != 1 {
			t.Fatal("payment count", count, err)
		}
		if scenario == "delivery-handover" {
			post("/operator/shipments/"+id+"/handover", op, map[string]int{"revision": 1}, 404)
		}
		if scenario == "delivery-loss" || scenario == "delivery-packaging-loss" {
			post(pay, guest, map[string]any{}, 409)
			return
		}
		if scenario == "delivery-release" {
			tx, err := s.db.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(ctx, "update reservations set state='released' where quote_id=$1", q); err != nil {
				t.Fatal(err)
			}
			done := make(chan error, 1)
			go func() {
				for range 100 {
					var waiting bool
					if err := tx.QueryRow(ctx, "select exists(select from pg_stat_activity where pg_backend_pid()=any(pg_blocking_pids(pid)))").Scan(&waiting); err != nil || waiting {
						break
					}
					time.Sleep(20 * time.Millisecond)
				}
				done <- tx.Commit(ctx)
			}()
			post(pay, guest, map[string]any{}, 409)
			if err := <-done; err != nil {
				t.Fatal(err)
			}
			return
		}
		if scenario == "delivery-link" {
			token := strings.Split(order["paymentUrl"].(string), "#")[1]
			post("/sandbox/confirm", "", map[string]string{"token": token}, 200)
			if inspect()["state"] != "queued" {
				t.Fatal("link confirmation failed")
			}
			return
		}
		if scenario == "delivery-tariff" {
			sql("INSERT INTO tariff_profiles(version,currency,snapshot) VALUES('new','RUB','{}')")
			post(pay, guest, map[string]any{}, 409)
			return
		}
		if scenario == "delivery-expired" {
			sql("update quotes set expires_at=now() where id=$1", q)
			post(pay, guest, map[string]any{}, 409)
			if inspect()["paymentState"] != "pending" {
				t.Fatal("charged expired option")
			}
			return
		}
		if scenario == "delivery-late" {
			post(pay, guest, map[string]bool{"deferWebhook": true}, 200)
			sql("update quotes set expires_at=now() where id=$1", q)
			t.Setenv("LOGISTICS_TARGET", "")
			post(pay, guest, map[string]any{}, 200)
			post(pay, guest, map[string]any{}, 200)
			if inspect()["state"] != "queued" {
				t.Fatal("lost paid order")
			}
			return
		}
	}
	switch scenario {
	case "late":
		sql("UPDATE reservations SET expires_at=now() WHERE quote_id=$1", q)
		call("POST", pay, guest, "late", "", 200)
		got := inspect()
		dash := call("GET", "/operator/dashboard", op, "", "", 200)
		machines := dash["printers"].([]any)
		if len(machines) != 1 || machines[0].(map[string]any)["id"] != printer || machines[0].(map[string]any)["name"] != "pilot" {
			t.Fatalf("unexpected printers %v", machines)
		}
		if dash["role"] != "administrator" || dash["paymentOrders"].(map[string]any)[pid] != id ||
			!reflect.DeepEqual(dash["payments"], []any{pid}) {
			t.Fatal("missing payment lookup")
		}
		if got["state"] != "manual_review" || len(got["jobs"].([]any)) != 0 {
			t.Fatal("started late payment")
		}
		post(reconcile, op, map[string]any{"action": "refund", "reason": "late"}, 202)
		got = inspect()
		if got["state"] != "cancelled" || got["refunded"] != got["total"].(map[string]any)["grandTotal"] {
			t.Fatal("expected cancellation and full refund", got)
		}
		dash = call("GET", "/operator/dashboard", op, "", "", 200)
		if len(dash["payments"].([]any)) != 0 || len(dash["paymentOrders"].(map[string]any)) != 0 {
			t.Fatal("refunded payment still under review", dash["payments"], dash["paymentOrders"])
		}
		return
	case "rollback":
		sql("ALTER TABLE production_jobs ADD CONSTRAINT fail_second CHECK (bed_number<2)")
		call("POST", pay, guest, "rollback", "", 422)
		got := inspect()
		if got["state"] != "awaiting_payment" || got["paymentState"] != "pending" || len(got["jobs"].([]any)) != 0 {
			t.Fatal("payment not atomic")
		}
		sql("ALTER TABLE production_jobs DROP CONSTRAINT fail_second")
		call("POST", pay, guest, "rollback", "", 200)
		return
	case "webhook", "reconcile":
		post(pay, guest, map[string]bool{"deferWebhook": true}, 200)
		if inspect()["state"] != "awaiting_payment" {
			t.Fatal("browser paid order")
		}
		if scenario == "reconcile" {
			post(reconcile, op, map[string]string{"action": "check", "reason": "missing event"}, 202)
			if inspect()["state"] != "queued" {
				t.Fatal("not reconciled")
			}
			return
		}
		secret := strings.Repeat("x", 32)
		t.Setenv("TEST_PAYMENT_SECRET", secret)
		router := httpapi.NewRouter(s.db, slog.New(slog.DiscardHandler), s.Register)
		event := map[string]any{"eventId": "test", "paymentId": pid, "orderId": id, "state": "succeeded", "currency": "RUB", "amount": 1}
		webhook := func(key string, status int) {
			t.Helper()
			b, _ := json.Marshal(event)
			req := httptest.NewRequest("POST", "/api/v1/payments/webhook", strings.NewReader(string(b)))
			req.Header.Set("Idempotency-Key", uuid.NewString())
			m := hmac.New(sha256.New, []byte(key))
			m.Write(b)
			req.Header.Set("X-Signature", hex.EncodeToString(m.Sum(nil)))
			w := httptest.NewRecorder()
			router.ServeHTTP(w, req)
			if w.Code != status {
				t.Fatalf("webhook %d want %d", w.Code, status)
			}
		}
		webhook("bad", 401)
		webhook(secret, 409)
		event["amount"] = order["total"].(map[string]any)["grandTotal"]
		webhook(secret, 202)
		webhook(secret, 202)
		if len(inspect()["jobs"].([]any)) != 2 {
			t.Fatal("wrong job count")
		}
		return
	case "cancel", "missing_event_cancel":
		if scenario == "cancel" {
			token := strings.Split(order["paymentUrl"].(string), "#")[1]
			post("/sandbox/confirm", "", map[string]string{"token": token}, 200)
		} else {
			post(pay, guest, map[string]bool{"deferWebhook": true}, 200)
		}
		post("/orders/"+id+"/cancel", guest, map[string]string{"reason": "changed plans"}, 200)
		if inspect()["state"] != "cancelled" || inspect()["refunded"] == float64(0) {
			t.Fatal("not cancelled")
		}
		post("/quote-versions/"+q+"/accept", guest, map[string]any{}, 409)
		return
	}
	call("POST", pay, guest, "paid", "", 200)
	call("POST", pay, guest, "paid2", "", 200)
	paid := inspect()
	jobs := paid["jobs"].([]any)
	if scenario == "delivery-split" {
		for _, v := range jobs {
			job := v.(map[string]any)
			path := "/operator/jobs/" + job["id"].(string) + "/attempts"
			post(path, op, map[string]any{"state": "running", "parts": []any{}}, 201)
			post(path, op, map[string]any{"state": "succeeded", "parts": []any{map[string]any{"partId": part, "good": 3, "defective": 0}}}, 201)
		}
		post("/operator/orders/"+id+"/quality", op, map[string]any{"approved": true, "packed": true, "dimensionsOK": true, "colorsOK": true, "reason": "ok"}, 200)
		splitHandover(t, s, call, guest, op, id, part)
		return
	}
	if paid["state"] != "queued" || len(jobs) != 2 {
		t.Fatalf("expected two beds: %v", paid)
	}
	if scenario == "delivery" || scenario == "delivery-courier" {
		return
	}
	if scenario == "production" {
		for _, days := range []int{30, 31} {
			post("/operator/orders/"+id+"/delay", op, map[string]any{"shipAt": time.Now().AddDate(1, 0, days), "reason": "test", "contact": "email"}, 200)
		}
	}
	stock := func() int64 {
		t.Helper()
		var mg int64
		if err := s.db.QueryRow(ctx, "SELECT remaining_milligrams FROM spools WHERE id=$1", spool).Scan(&mg); err != nil {
			t.Fatal(err)
		}
		return mg
	}
	initial := stock()
	perPiece := (1000000 - initial) / 6
	attempts := func(i, good, bad int) {
		t.Helper()
		job := jobs[i].(map[string]any)["id"].(string)
		path := "/operator/jobs/" + job + "/attempts"
		post(path, op, map[string]any{"state": "running", "parts": []any{}}, 201)
		state, jobState, reason := "succeeded", "completed", ""
		if bad > 0 {
			jobState, reason = "failed", "warping"
		}
		if good == 0 {
			state, reason = "failed", "power loss"
		}
		result := map[string]any{"state": state, "parts": []map[string]any{{"partId": part, "good": good, "defective": bad}}}
		if scenario == "defects" && bad > 0 {
			result["reason"] = "  "
			post(path, op, result, 422)
			result["state"] = "failed"
			if good == 0 {
				result["state"] = "succeeded"
				delete(result, "reason")
				post(path, op, result, 422)
			}
			result["reason"] = reason
			post(path, op, result, 422)
			result["state"] = state
		}
		result["reason"] = reason
		post(path, op, result, 201)
		if scenario != "defects" {
			return
		}
		got := inspect()
		j := got["jobs"].([]any)[i].(map[string]any)
		history := j["attempts"].([]any)
		last := history[len(history)-1].(map[string]any)
		if j["state"] != jobState || last["state"] != state || last["reason"] != reason ||
			last["good"] != float64(good) || last["defective"] != float64(bad) || !reflect.DeepEqual(got["total"], paid["total"]) {
			t.Fatal("unexpected production result", j, got["total"])
		}
		if bad > 0 {
			var saved bool
			err := s.db.QueryRow(ctx, `SELECT EXISTS (SELECT FROM state_events
 WHERE entity_kind='job' AND entity_id=$1 AND to_state='failed' AND reason=$2)`, job, reason).Scan(&saved)
			if err != nil || !saved {
				t.Fatal("missing job failure reason", reason, err)
			}
		}
	}
	if scenario == "defects" {
		attempts(0, 0, 4)
		if stock() != initial || perPiece <= 0 {
			t.Fatal("incorrect initial material charge")
		}
	}
	attempts(0, 3, 1)
	if scenario == "defects" && stock() != initial-4*perPiece {
		t.Fatal("expected a four-piece reprint")
	}
	attempts(1, 2, 0)
	quality := "/operator/orders/" + id + "/quality"
	check := map[string]any{"approved": true, "reason": "dimensions and color checked", "dimensionsOK": true, "colorsOK": true, "packed": true}
	post(quality, op, check, 409)
	post("/operator/shipments", op, map[string]string{"orderId": id}, 409)
	if scenario == "shortage" {
		sql("UPDATE spools SET remaining_milligrams=0")
		post("/operator/jobs/"+jobs[0].(map[string]any)["id"].(string)+"/attempts", op, map[string]any{"state": "running", "parts": []any{}}, 409)
		return
	}
	var before int64
	if scenario == "paint" {
		router := httpapi.NewRouter(s.db, slog.Default(), s.Register)
		req := httptest.NewRequest("GET", "/api/v1/operator/orders/"+id+"/model?partId="+part+"&format=3mf", nil)
		req.Header.Set("Authorization", "Bearer "+op)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != 200 || w.Header().Get("Content-Type") != "model/3mf" {
			t.Fatalf("paint export: %d %s", w.Code, w.Header().Get("Content-Type"))
		}
		checkPaintArchive(t, w.Body.Bytes())
		if err = s.db.QueryRow(ctx, "SELECT remaining_milligrams FROM spools WHERE id=$1", ink).Scan(&before); err != nil || before >= 1000000 {
			t.Fatal("missing ink debit", err)
		}
	}
	attempts(0, 1, 0)
	if scenario == "defects" && stock() != initial-5*perPiece {
		t.Fatal("expected only one additional piece")
	}
	if scenario == "paint" {
		var after int64
		if err = s.db.QueryRow(ctx, "SELECT remaining_milligrams FROM spools WHERE id=$1", ink).Scan(&after); err != nil || before-after != (1000000-before)/6 {
			t.Fatal("missing ink reprint debit", err)
		}
	}
	post(quality, op, map[string]any{"approved": true, "reason": "no checks"}, 422)
	post(quality, op, check, 200)
	if scenario == "delivery-handover" {
		post("/operator/shipments", op, map[string]string{"orderId": id}, 409)
		pickupHandover(t, s, call, guest, op, id)
		return
	}
	shipment := admin("shipments", map[string]string{"orderId": id})
	if inspect()["shipmentId"] != shipment {
		t.Fatal("missing shipment")
	}
	wantAttempts := 2
	if scenario == "defects" {
		wantAttempts = 3
	}
	if len(inspect()["jobs"].([]any)[0].(map[string]any)["attempts"].([]any)) != wantAttempts {
		t.Fatal("missing reprint")
	}
	if shipment != admin("shipments", map[string]string{"orderId": id}) {
		t.Fatal("duplicate shipment")
	}
	post("/operator/shipments/"+shipment+"/tracking", op, map[string]string{"carrier": "local", "trackingNumber": "TEST-1"}, 200)
	if got := call("GET", "/orders/"+id, guest, "", "", 200); got["state"] != "shipped" || got["trackingNumber"] != "TEST-1" {
		t.Fatal("missing tracking")
	}
	post("/operator/shipments/"+shipment+"/delivered", op, map[string]string{"reason": "local receipt"}, 200)
	if inspect()["state"] != "completed" {
		t.Fatal("delivery not recorded")
	}
	if err := shop.Deliver(ctx, s.db); err != nil {
		t.Fatal(err)
	}
	sql("UPDATE messages SET state='pending' WHERE channel='outbox'")
	if err := shop.Deliver(ctx, s.db); err != nil {
		t.Fatal(err)
	}
	dash := call("GET", "/operator/dashboard", op, "", "", 200)
	want := 5
	if scenario == "production" {
		want = 6
		items := call("GET", "/customer/notifications", guest, "", "", 200)["items"].([]any)
		if len(items) != 7 {
			t.Fatal(items)
		}
		for i, topic := range []string{"tracking", "ready", "printing", "delay", "delay", "paid", "offer"} {
			if items[i].(map[string]any)["topic"] != topic {
				t.Fatal(items)
			}
		}
	}
	if len(dash["mail"].([]any)) != want {
		t.Fatal("mail not idempotent")
	}
}
