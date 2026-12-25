package access

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/SherClockHolmes/webpush-go"
)

func TestNotificationSettings(t *testing.T) {
	s, call := setup(t)
	const path = "/customer/notifications"
	guest := call("POST", "/guest/sessions", "", "guest", "", 201)["token"].(string)
	call("GET", path, guest, "", "", 403)
	token := call("POST", "/customer/register", guest, "register", `{"email":"buyer@example.org","password":"test-password"}`, 201)["token"].(string)
	data := call("GET", path, token, "", "", 200)
	prefs := data["settings"].(map[string]any)
	if len(prefs) != 6 || len(data["items"].([]any)) != 0 {
		t.Fatal(data)
	}
	b, _ := json.Marshal(prefs)
	call("PUT", path, token, "", "{}", 400)
	call("PUT", path, token, "", strings.ReplaceAll(string(b), `"email":true`, `"email":false`), 204)
	saved := call("GET", path, token, "", "", 200)["settings"].(map[string]any)
	if saved["paid"].(map[string]any)["email"] != false {
		t.Fatal(saved)
	}

	ctx := t.Context()
	_, err := s.db.Exec(ctx, `INSERT INTO notification_events(owner_id,topic,target_id,channels)
 SELECT principal_id,'paid',gen_random_uuid(),'{"app":true}' FROM customer_accounts,generate_series(1,21)`)
	if err != nil {
		t.Fatal(err)
	}
	data = call("GET", path, token, "", "", 200)
	if len(data["items"].([]any)) != 20 {
		t.Fatal(data)
	}
	page := call("GET", path+"/before/"+data["next"].(string), token, "", "", 200)
	if len(page["items"].([]any)) != 1 {
		t.Fatal(page)
	}
	other := call("POST", "/guest/sessions", "", "guest2", "", 201)["token"].(string)
	other = call("POST", "/customer/register", other, "register2", `{"email":"owner@example.org","password":"test-password"}`, 201)["token"].(string)
	call("PUT", path+"/read/21", other, "", "", 404)
	call("PUT", path+"/read/21", token, "", "", 204)
	if call("GET", path, token, "", "", 200)["items"].([]any)[0].(map[string]any)["read"] != true {
		t.Fatal("not marked read")
	}
	private, public, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("VAPID_PRIVATE_KEY", private)
	t.Setenv("VAPID_SUBJECT", "test@example.org")
	sub := `{"transport":"web","endpoint":"https://fcm.googleapis.com/device1","keys":{"auth":"AAAAAAAAAAAAAAAAAAAAAA","p256dh":"` + public + `"}}`
	call("PUT", "/customer/push", token, "", sub, 204)
	second := call("POST", "/customer/sessions", "", "login", `{"email":"buyer@example.org","password":"test-password"}`, 201)["token"].(string)
	call("PUT", "/customer/push", second, "", strings.Replace(sub, "device1", "device2", 1), 204)
	call("PUT", "/customer/push", other, "", sub, 204)
	if call("GET", path, token, "", "", 200)["connected"] != false || call("GET", path, second, "", "", 200)["connected"] != true {
		t.Fatal("wrong device moved")
	}
	call("DELETE", "/customer/push", other, "", "", 204)
	call("DELETE", "/guest/sessions", second, "", "", 204)
	var count int
	if err = s.db.QueryRow(ctx, "SELECT count(*) FROM push_devices").Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
	}
}
