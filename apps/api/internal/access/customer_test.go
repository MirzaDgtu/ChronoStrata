package access

import (
	"strings"
	"testing"
	"time"
)

func TestCustomerPasswordLength(t *testing.T) {
	for _, tt := range []struct {
		name, password string
		valid          bool
	}{
		{"seven Cyrillic letters", "абвгдеж", false},
		{"eight Cyrillic letters", "абвгдежз", true},
		{"eight ASCII characters", "abcdef12", true},
		{"seven emoji", strings.Repeat("🙂", 7), false},
		{"byte limit", strings.Repeat("я", 128), true},
		{"too long", strings.Repeat("я", 129), false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			credentials := login{Email: "buyer@example.test", Password: tt.password}
			if credentials.validRegistration() != tt.valid {
				t.Fatalf("expected valid=%t", tt.valid)
			}
		})
	}
}

func TestCustomerRegistration(t *testing.T) {
	t.Setenv("PILOT_MODE", "test")
	s, call := setup(t)
	guest := call("POST", "/guest/sessions", "", "new", "", 201)["token"].(string)
	link := call("POST", "/guest/links", guest, "link", "", 201)["url"].(string)
	var model string
	if err := s.db.QueryRow(t.Context(), "INSERT INTO model_files(owner_id) SELECT principal_id FROM access_sessions WHERE token_hash=$1 RETURNING id", digest(guest)).Scan(&model); err != nil {
		t.Fatal(err)
	}
	const body = `{"email":"Client@example.org","password":"unique-test-credential"}`
	const register = "/customer/register"
	call("POST", register, guest, "short", `{"email":"client@example.org","password":"short"}`, 400)
	token := call("POST", register, guest, "register", body, 201)["token"].(string)
	call("GET", "/orders", guest, "", "", 401)
	call("POST", "/guest/resume", "", "resume", `{"token":"`+link[len("/resume#"):]+`"}`, 401)
	call("POST", "/guest/links", token, "link2", "", 403)
	call("GET", "/operator/dashboard", token, "", "", 403)
	call("POST", "/operator/sessions", "", "staff", body, 401)
	call("POST", "/customer/sessions", "", "wrong", `{"email":"client@example.org","password":"wrong"}`, 401)
	call("DELETE", "/guest/sessions", token, "", "", 204)
	call("GET", "/orders", token, "", "", 401)
	other := call("POST", "/guest/sessions", "", "other", "", 201)["token"].(string)
	call("POST", register, other, "duplicate", body, 409)
	if len(call("GET", "/orders", other, "", "", 200)["models"].([]any)) != 0 {
		t.Fatal("leaked model")
	}
	normal := call("POST", "/customer/sessions", "", "login", body, 201)
	expires, err := time.Parse(time.RFC3339, normal["expiresAt"].(string))
	if err != nil || time.Until(expires) > 24*time.Hour || time.Until(expires) <= 0 {
		t.Fatal("unexpected default expiry")
	}
	remember := strings.TrimSuffix(body, "}") + `,"rememberMe":true}`
	call("POST", "/operator/sessions", "", "no-extension", remember, 400)
	saved := call("POST", "/customer/sessions", "", "saved", remember, 201)
	token = saved["token"].(string)
	var deadline time.Time
	if err := s.db.QueryRow(t.Context(), "SELECT expires_at FROM access_sessions WHERE token_hash=$1", digest(token)).Scan(&deadline); err != nil {
		t.Fatal(err)
	}
	if remaining := time.Until(deadline); remaining > 30*24*time.Hour || remaining < 30*24*time.Hour-time.Minute {
		t.Fatal("unexpected remembered expiry")
	}
	call("DELETE", "/guest/sessions", token, "", "", 204)
	call("GET", "/orders", token, "", "", 401)
	token = normal["token"].(string)
	data := call("GET", "/orders", token, "", "", 200)
	if data["email"] != "client@example.org" || len(data["models"].([]any)) != 1 || data["models"].([]any)[0] != model {
		t.Fatal("lost customer history")
	}
}
