package access

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type identityProvider struct{ id, secret, authorize, token, profile, callback, scope string }

func provider(name string) (identityProvider, bool) {
	origin := strings.TrimSuffix(os.Getenv("ACCOUNT_ORIGIN"), "/")
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" || u.Scheme != "https" || u.User != nil || u.RequestURI() != "/" || u.Fragment != "" {
		return identityProvider{}, false
	}
	p := identityProvider{callback: origin + "/api/v1/oauth/" + name}
	switch name {
	case "yandex":
		p.id, p.secret = os.Getenv("YANDEX_CLIENT_ID"), os.Getenv("YANDEX_CLIENT_SECRET")
		p.authorize, p.token, p.profile, p.scope = "https://oauth.yandex.ru/authorize", "https://oauth.yandex.ru/token", "https://login.yandex.ru/info?format=json", "login:info login:email"
		return p, p.id != "" && p.secret != ""
	case "vk":
		p.id = os.Getenv("VK_CLIENT_ID")
		p.authorize, p.token, p.profile, p.scope = "https://id.vk.com/authorize", "https://id.vk.com/oauth2/auth", "https://id.vk.com/oauth2/user_info", "email"
		return p, p.id != ""
	}
	return p, false
}

func (s *Service) providers(w http.ResponseWriter, r *http.Request, a actor) int {
	names := []string{}
	for _, name := range []string{"yandex", "vk"} {
		if _, ok := provider(name); ok {
			names = append(names, name)
		}
	}
	return send(w, 200, map[string]any{"items": names})
}

func (s *Service) beginLogin(w http.ResponseWriter, r *http.Request, a actor) int {
	var in struct{ Provider string }
	if !decode(r, &in) {
		return 400
	}
	p, ok := provider(in.Provider)
	if !ok {
		return 404
	}
	var session any
	ctx := r.Context()
	if a.hash != "" {
		var verified bool
		err := s.db.QueryRow(ctx, "SELECT verified_at IS NOT NULL FROM customer_accounts WHERE principal_id=$1", a.id).Scan(&verified)
		if errors.Is(err, pgx.ErrNoRows) || err == nil && !verified {
			return 403
		}
		if err != nil {
			return 500
		}
		session = a.hash
	}
	state, browser := rand.Text()+rand.Text(), rand.Text()+rand.Text()
	_, err := s.db.Exec(ctx, "INSERT INTO login_intents(state_hash,provider,browser_hash,session_hash) VALUES($1,$2,$3,$4)", digest(state), in.Provider, digest(browser), session)
	if err != nil {
		return 500
	}
	sum := sha256.Sum256([]byte(browser))
	query := url.Values{"client_id": {p.id}, "redirect_uri": {p.callback}, "response_type": {"code"}, "scope": {p.scope}, "state": {state}, "code_challenge_method": {"S256"}, "code_challenge": {base64.RawURLEncoding.EncodeToString(sum[:])}}
	return send(w, 200, map[string]string{"url": p.authorize + "?" + query.Encode(), "browser": browser})
}

type exchangeRequest struct{ Provider, Code, DeviceID, State, Browser string }

func (s *Service) providerJSON(ctx context.Context, endpoint string, form url.Values, auth string, out any) bool {
	method := "POST"
	if form == nil {
		method = "GET"
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return false
	}
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	if auth != "" {
		req.Header.Set("Authorization", "OAuth "+auth)
	}
	res, err := s.oauthClient.Do(req)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	return res.StatusCode == 200 && json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(out) == nil
}

func (s *Service) identity(ctx context.Context, p identityProvider, in exchangeRequest) (string, string) {
	form := url.Values{"grant_type": {"authorization_code"}, "client_id": {p.id}, "code": {in.Code}, "redirect_uri": {p.callback}, "code_verifier": {in.Browser}}
	if in.Provider == "yandex" {
		form.Set("client_secret", p.secret)
	} else {
		if in.DeviceID == "" {
			return "", ""
		}
		form.Set("device_id", in.DeviceID)
		form.Set("state", in.State)
	}
	var token struct {
		Access string `json:"access_token"`
	}
	if !s.providerJSON(ctx, p.token, form, "", &token) || token.Access == "" {
		return "", ""
	}
	if in.Provider == "yandex" {
		var profile struct {
			ID    string
			Email string `json:"default_email"`
		}
		if s.providerJSON(ctx, p.profile, nil, token.Access, &profile) {
			return profile.ID, profile.Email
		}
	} else {
		var profile struct {
			User struct {
				ID    json.Number `json:"user_id"`
				Email string
			}
		}
		if s.providerJSON(ctx, p.profile, url.Values{"client_id": {p.id}, "access_token": {token.Access}}, "", &profile) {
			return profile.User.ID.String(), profile.User.Email
		}
	}
	return "", ""
}

func (s *Service) exchange(w http.ResponseWriter, r *http.Request, a actor) int {
	var in exchangeRequest
	if !decode(r, &in) || in.Code == "" || in.State == "" || in.Browser == "" {
		return 400
	}
	p, ok := provider(in.Provider)
	if !ok {
		return 404
	}
	ctx := r.Context()
	var session *string
	err := s.db.QueryRow(ctx, `DELETE FROM login_intents WHERE state_hash=$1 AND provider=$2 AND browser_hash=$3 AND expires_at>now() RETURNING session_hash`, digest(in.State), in.Provider, digest(in.Browser)).Scan(&session)
	if errors.Is(err, pgx.ErrNoRows) {
		return 400
	}
	if err != nil {
		return 500
	}
	if session != nil && *session != digest(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")) {
		return 403
	}
	subject, email := s.identity(ctx, p, in)
	if subject == "" {
		return 400
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return 500
	}
	defer tx.Rollback(ctx)
	if session != nil {
		a.hash = *session
		err = tx.QueryRow(ctx, "SELECT principal_id FROM access_sessions WHERE token_hash=$1", a.hash).Scan(&a.id)
		if errors.Is(err, pgx.ErrNoRows) {
			return 403
		}
		if err != nil {
			return 500
		}
		if status := lockCustomer(ctx, tx, a); status != 0 {
			return status
		}
		tag, err := tx.Exec(ctx, `INSERT INTO customer_identities(provider,subject,owner_id)
 SELECT $1,$2,principal_id FROM access_sessions JOIN customer_accounts USING(principal_id)
 WHERE token_hash=$3 AND expires_at>now() AND verified_at IS NOT NULL ON CONFLICT DO NOTHING`, in.Provider, subject, *session)
		if err != nil {
			return 500
		}
		if tag.RowsAffected() == 0 {
			return 409
		}
		if tx.Commit(ctx) != nil {
			return 500
		}
		w.WriteHeader(204)
		return 0
	}
	// Only the provider's stable subject can select an existing account.
	err = tx.QueryRow(ctx, `SELECT principal_id FROM customer_identities JOIN customer_accounts ON owner_id=principal_id WHERE provider=$1 AND subject=$2 FOR SHARE`, in.Provider, subject).Scan(&a.id)
	if errors.Is(err, pgx.ErrNoRows) {
		l := login{strings.ToLower(strings.TrimSpace(email)), rand.Text() + rand.Text()}
		if !l.validRegistration() {
			return 422
		}
		hash, err := hashPassword(ctx, l.Password)
		if err != nil {
			return 500
		}
		if err = tx.QueryRow(ctx, "INSERT INTO principals(role) VALUES('guest') RETURNING id").Scan(&a.id); err != nil {
			return 500
		}
		tag, err := tx.Exec(ctx, "INSERT INTO customer_accounts(principal_id,email,password_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", a.id, l.Email, hash)
		if err != nil {
			return 500
		}
		if tag.RowsAffected() == 0 {
			return 409
		}
		tag, err = tx.Exec(ctx, "INSERT INTO customer_identities(provider,subject,owner_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", in.Provider, subject, a.id)
		if err != nil {
			return 500
		}
		if tag.RowsAffected() == 0 {
			return 409
		}
		if n := s.challenge(ctx, tx, a, "verify"); n != 0 {
			return n
		}
	} else if err != nil {
		return 500
	}
	token := rand.Text()
	expires := time.Now().UTC().Add(min(s.sessionTTL, 24*time.Hour))
	_, err = tx.Exec(ctx, "INSERT INTO access_sessions(token_hash,principal_id,expires_at,started_at,device) VALUES($1,$2,$3,now(),left($4,300))", digest(token), a.id, expires, strings.ToValidUTF8(r.UserAgent(), ""))
	if err == nil {
		if old, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); ok {
			_, err = tx.Exec(ctx, "DELETE FROM push_devices WHERE session_hash=$1", digest(old))
		}
	}
	if err != nil || tx.Commit(ctx) != nil {
		return 500
	}
	return send(w, 201, map[string]any{"token": token, "expiresAt": expires})
}
