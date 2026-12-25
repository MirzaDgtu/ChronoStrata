package access

import (
	"strings"
	"testing"
)

func TestCustomerProfile(t *testing.T) {
	_, call := setup(t)
	const path = "/customer/profile"
	const credentials = `{"email":"buyer@example.org","password":"test-password"}`
	const delivery = `{"fullName":"Иванов Иван","phone":"+7 900 123-45-67","email":"mail@example.org","postalCode":"101000","city":"Москва","street":"Садовая","house":"12","flat":"15"}`
	call("GET", path, "", "", "", 401)
	guest := call("POST", "/guest/sessions", "", "guest", "", 201)["token"].(string)
	call("GET", path, guest, "", "", 403)
	call("PUT", path, guest, "", delivery, 403)
	token := call("POST", "/customer/register", guest, "register", credentials, 201)["token"].(string)
	if data := call("GET", path, token, "", "", 200); data["email"] != "buyer@example.org" || data["delivery"] != nil {
		t.Fatal("expected account email only")
	}
	call("PUT", path, token, "", delivery, 200)
	call("PUT", path, token, "", strings.Replace(delivery, "101000", "bad", 1), 400)
	call("PUT", path, token, "", strings.Replace(delivery, "Садовая", `street\nkey`, 1), 400)
	call("DELETE", "/guest/sessions", token, "", "", 204)
	token = call("POST", "/customer/sessions", "", "login", credentials, 201)["token"].(string)
	saved := call("GET", path, token, "", "", 200)["delivery"].(map[string]any)
	if saved["fullName"] != "Иванов Иван" || saved["flat"] != "15" || saved["email"] != "mail@example.org" {
		t.Fatal("missing saved details")
	}
	other := call("POST", "/guest/sessions", "", "other", "", 201)["token"].(string)
	other = call("POST", "/customer/register", other, "register2", strings.Replace(credentials, "buyer", "other", 1), 201)["token"].(string)
	if call("GET", path, other, "", "", 200)["delivery"] != nil {
		t.Fatal("exposed another customer's profile")
	}
	call("DELETE", path, other, "", "", 204)
	if call("GET", path, token, "", "", 200)["delivery"] == nil {
		t.Fatal("another customer deleted profile")
	}
	call("DELETE", path, token, "", "", 204)
	if call("GET", path, token, "", "", 200)["delivery"] != nil {
		t.Fatal("profile not cleared")
	}
}
