package access

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
)

type identityTransport func(*http.Request) (*http.Response, error)

func (f identityTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestFederatedLogin(t *testing.T) {
	t.Setenv("ACCOUNT_ORIGIN", "https://example.org")
	t.Setenv("YANDEX_CLIENT_ID", "client")
	t.Setenv("YANDEX_CLIENT_SECRET", "secret")
	t.Setenv("VK_CLIENT_ID", "client")
	s, call := setup(t)
	subject := "123"
	s.oauthClient = &http.Client{Transport: identityTransport(func(r *http.Request) (*http.Response, error) {
		response := `{"access_token":"test"}`
		switch r.URL.Host {
		case "login.yandex.ru":
			response = fmt.Sprintf(`{"id":"%s","default_email":"buyer@example.org"}`, subject)
		case "id.vk.com":
			if strings.HasSuffix(r.URL.Path, "user_info") {
				response = `{"user":{"user_id":"192","email":"buyer@example.org"}}`
			}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(response))}, nil
	})}
	flow := func(provider, token string, want int) string {
		path := "/customer/oauth"
		if token != "" {
			path = "/customer/link"
		}
		start := call("POST", path, token, "start", `{"provider":"`+provider+`"}`, 200)
		u, err := url.Parse(start["url"].(string))
		if err != nil {
			t.Fatal(err)
		}
		state := u.Query().Get("state")
		if state == "" || u.Query().Get("code_challenge") == "" {
			t.Fatal("missing state or PKCE")
		}
		data := map[string]string{"state": state, "provider": provider, "browser": "wrong", "code": "test", "deviceId": "device"}
		send := func(status int) map[string]any {
			b, _ := json.Marshal(data)
			return call("POST", "/customer/exchange", token, "exchange", string(b), status)
		}
		send(400)
		data["browser"] = start["browser"].(string)
		data["state"] = "mismatched"
		send(400)
		data["state"] = state
		if want == 400 {
			if _, err := s.db.Exec(t.Context(), "UPDATE login_intents SET expires_at=now()-interval '1 second'"); err != nil {
				t.Fatal(err)
			}
		}
		result := send(want)
		send(400)
		out, _ := result["token"].(string)
		return out
	}
	flow("yandex", "", 400)
	token := flow("yandex", "", 201)
	flow("yandex", "", 201)
	subject = "456"
	flow("yandex", "", 409)
	call("POST", "/customer/verify", token, "verify", `{"code":"`+proof(t, s, "verify")+`"}`, 204)
	flow("vk", token, 204)
	flow("vk", "", 201)
}
