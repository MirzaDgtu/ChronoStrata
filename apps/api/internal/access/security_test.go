package access

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
)

func proof(t *testing.T, s *Service, purpose string) string {
	t.Helper()
	var code string
	if err := s.db.QueryRow(t.Context(), "SELECT local_proof FROM account_challenges WHERE purpose=$1", purpose).Scan(&code); err != nil {
		t.Fatal(err)
	}
	return code
}

func TestCustomerSecurity(t *testing.T) {
	s, call := setup(t)
	const old = `{"email":"a@example.org","password":"password1"}`
	g := call("POST", "/guest/sessions", "", "g", "", 201)["token"].(string)
	c := call("POST", "/customer/register", g, "r", old, 201)["token"].(string)
	v := fmt.Sprintf(`{"code":"%s"}`, proof(t, s, "verify"))
	call("POST", "/customer/verify", c, "v", v, 204)
	call("POST", "/customer/verify", c, "v2", v, 400)
	if call("GET", "/customer/profile", c, "", "", 200)["emailVerified"] != true {
		t.Fatal("unverified")
	}
	d := call("POST", "/customer/sessions", "", "d", old, 201)["token"].(string)
	list := call("GET", "/customer/devices", c, "", "", 200)["items"].([]any)
	if len(list) != 2 {
		t.Fatal(list)
	}
	call("POST", "/customer/revoke", c, "all", `{"id":"others"}`, 204)
	call("GET", "/customer/profile", d, "", "", 401)
	for i, e := range []string{"nobody@example.org", "a@example.org"} {
		call("POST", "/customer/recovery", "", fmt.Sprint(i), fmt.Sprintf(`{"email":"%s"}`, e), 202)
	}
	body := fmt.Sprintf(`{"token":"%s","password":"new-password"}`, proof(t, s, "reset"))
	results := make(chan int, 2)
	for range 2 {
		go func() {
			r := httptest.NewRequest("POST", "/api/v1/customer/reset", strings.NewReader(body))
			r.Header.Set("Content-Type", "application/json")
			r.Header.Set("Idempotency-Key", "redeem")
			rec := httptest.NewRecorder()
			s.handle("", s.security)(rec, r)
			results <- rec.Code
		}()
	}
	if first, second := <-results, <-results; !(first == 204 && second == 400 || first == 400 && second == 204) {
		t.Fatalf("reset results %d, %d", first, second)
	}
	call("POST", "/customer/reset", "", "again", body, 400)
	call("GET", "/customer/profile", c, "", "", 401)
	call("POST", "/customer/sessions", "", "old", old, 401)
	call("POST", "/customer/sessions", "", "new", `{"email":"a@example.org","password":"new-password"}`, 201)
}

func TestDeviceOwnership(t *testing.T) {
	_, call := setup(t)
	create := func(name string) string {
		g := call("POST", "/guest/sessions", "", name, "", 201)["token"].(string)
		return call("POST", "/customer/register", g, name, `{"email":"`+name+`@example.org","password":"password1"}`, 201)["token"].(string)
	}
	owner, other := create("owner"), create("other")
	second := call("POST", "/customer/sessions", "", "more", `{"email":"owner@example.org","password":"password1"}`, 201)["token"].(string)
	list := call("GET", "/customer/devices", owner, "", "", 200)["items"].([]any)
	for _, item := range list {
		d := item.(map[string]any)
		payload := fmt.Sprintf(`{"id":"%s"}`, d["public_id"])
		call("POST", "/customer/revoke", other, "foreign", payload, 404)
		if d["current"] == true {
			call("POST", "/customer/revoke", owner, "self", payload, 404)
		} else {
			call("POST", "/customer/revoke", owner, "one", payload, 204)
		}
	}
	call("GET", "/customer/profile", second, "", "", 401)
	call("GET", "/customer/profile", owner, "", "", 200)
}

func TestChallengeLimits(t *testing.T) {
	s, call := setup(t)
	g := call("POST", "/guest/sessions", "", "g", "", 201)["token"].(string)
	c := call("POST", "/customer/register", g, "reg", `{"email":"owner@example.org","password":"password1"}`, 201)["token"].(string)
	call("POST", "/customer/verification", c, "early", "{}", 429)
	call("POST", "/customer/password-code", c, "send", "{}", 202)
	code := proof(t, s, "change")
	change := func(value string) {
		call("POST", "/customer/password", c, "change", `{"password":"password2","code":"`+value+`"}`, 400)
	}
	for range 5 {
		change("xxxxxx")
	}
	change(code)
	if _, err := s.db.Exec(t.Context(), "UPDATE account_challenges SET attempts=0,expires_at=now()-interval '1 second'"); err != nil {
		t.Fatal(err)
	}
	change(code)
	call("POST", "/customer/verify", c, "expired", `{"code":"`+proof(t, s, "verify")+`"}`, 400)
	call("POST", "/customer/recovery", "", "recover", `{"email":"owner@example.org"}`, 202)
	if _, err := s.db.Exec(t.Context(), "UPDATE account_challenges SET expires_at=now()-interval '1 second'"); err != nil {
		t.Fatal(err)
	}
	call("POST", "/customer/reset", "", "expired", `{"password":"password2","token":"`+proof(t, s, "reset")+`"}`, 400)
	call("GET", "/customer/profile", c, "", "", 200)
}

func TestFailedDeliverySchedulesRetry(t *testing.T) {
	s, call := setup(t)
	s.localMail = false
	t.Setenv("SMTP_HOST", "127.0.0.1")
	t.Setenv("SMTP_PORT", "0")
	g := call("POST", "/guest/sessions", "", "guest", "", 201)["token"].(string)
	call("POST", "/customer/register", g, "reg", `{"email":"customer@example.test","password":"password1"}`, 201)
	if err := s.deliverMail(t.Context()); err == nil {
		t.Fatal("expected failed delivery")
	}
	var retry bool
	if err := s.db.QueryRow(t.Context(), "SELECT local_proof IS NULL AND next_delivery>now() AND next_delivery<expires_at FROM account_challenges").Scan(&retry); err != nil || !retry {
		t.Fatal("no retry scheduled", err)
	}
}
