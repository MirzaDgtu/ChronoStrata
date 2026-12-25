package access

import "testing"

func TestChangeCustomerPassword(t *testing.T) {
	s, call := setup(t)
	const path = "/customer/password"
	const old = `{"email":"owner@example.org","password":"initial-password"}`
	const next = `{"password":"новый123"}`
	const loginBody = `{"email":"owner@example.org","password":"новый123"}`
	call("POST", path, "", "no-session", next, 401)
	guest := call("POST", "/guest/sessions", "", "guest", "", 201)["token"].(string)
	call("POST", path, guest, "guest-change", next, 403)
	current := call("POST", "/customer/register", guest, "register", old, 201)["token"].(string)
	second := call("POST", "/customer/sessions", "", "second", old, 201)["token"].(string)
	call("POST", path, current, "short", `{"password":"абвгдеж"}`, 400)
	call("POST", path, current, "unknown", loginBody, 400)
	call("GET", "/customer/profile", second, "", "", 200)
	call("POST", path, current, "missing", next, 400)
	call("POST", "/customer/password-code", current, "send", "{}", 202)
	confirmed := next[:len(next)-1] + `,"code":"` + proof(t, s, "change") + `"}`
	call("POST", path, second, "wrong-session", confirmed, 400)
	rotated := call("POST", path, current, "change", confirmed, 201)["token"].(string)
	call("GET", "/customer/profile", current, "", "", 401)
	call("GET", "/customer/profile", second, "", "", 401)
	call("POST", path, second, "revoked", next, 401)
	call("POST", path, rotated, "reuse", confirmed, 400)
	call("GET", "/customer/profile", rotated, "", "", 200)
	call("POST", "/customer/sessions", "", "old", old, 401)
	call("POST", "/customer/sessions", "", "new", loginBody, 201)
}
