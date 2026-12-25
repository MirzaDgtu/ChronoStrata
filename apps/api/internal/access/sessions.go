package access

import (
	"crypto/rand"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Credentials are returned once. A retry key alone must never grant a session.
func (s *Service) issue(w http.ResponseWriter, r *http.Request, a actor) int {
	ctx := r.Context()
	path := r.URL.Path
	var credentials login
	var remember bool
	var code, newPassword string
	customer := path == "/api/v1/customer/sessions"
	var hash []byte
	const changePassword = "/api/v1/customer/password"
	const registration = "/api/v1/customer/register"
	staff := path == "/api/v1/operator/sessions"
	if staff || customer || path == registration {
		if customer {
			var request struct {
				login
				RememberMe bool
			}
			if !decode(r, &request) {
				return 400
			}
			credentials, remember = request.login, request.RememberMe
		} else if !decode(r, &credentials) {
			return 400
		}
		credentials.Email = strings.ToLower(strings.TrimSpace(credentials.Email))
		if path == registration {
			if !credentials.validRegistration() {
				return 400
			}
			var err error
			hash, err = hashPassword(ctx, credentials.Password)
			if err != nil {
				return 500
			}
		} else {
			var status int
			hash, status = s.authenticate(ctx, &a, credentials, staff)
			if status != 0 {
				return status
			}
		}
	} else if path == changePassword {
		var request struct{ Password, Code string }
		if !decode(r, &request) || !validCustomerPassword(request.Password) {
			return 400
		}
		code, newPassword = request.Code, request.Password
	}
	var link struct{ Token string }
	if path == "/api/v1/guest/resume" && (!decode(r, &link) || link.Token == "") {
		return 400
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return 500
	}
	defer tx.Rollback(ctx)
	scope := a.id
	if path == registration || path == "/api/v1/guest/links" {
		if status := lockGuest(ctx, tx, a.id); status != 0 {
			return status
		}
	}
	switch path {
	case "/api/v1/customer/sessions":
		// Serialize session issuance with password changes. A password verified
		// before the change cannot issue a new session after it commits.
		tag, err := tx.Exec(ctx, "SELECT principal_id FROM customer_accounts WHERE principal_id=$1 AND password_hash=$2 FOR SHARE", a.id, hash)
		if err != nil {
			return 500
		}
		if tag.RowsAffected() == 0 {
			return 401
		}
	case changePassword:
		if n := s.consumeCode(ctx, tx, a, "change", code); n != 0 {
			return n
		}
		if _, err = tx.Exec(ctx, "DELETE FROM account_challenges WHERE owner_id=$1 AND purpose='reset'", a.id); err != nil {
			return 500
		}
		hash, err = hashPassword(ctx, newPassword)
		if err != nil {
			return 500
		}
		if status := replacePassword(ctx, tx, a, hash); status != 0 {
			return status
		}

	case registration:
		if status := registerCustomer(ctx, tx, a, credentials.Email, hash); status != 0 {
			return status
		}
		if n := s.challenge(ctx, tx, a, "verify"); n != 0 {
			return n
		}
	case "/api/v1/guest/sessions":
		err = tx.QueryRow(ctx, "INSERT INTO principals(role) VALUES('guest') RETURNING id").Scan(&a.id)
	case "/api/v1/guest/resume":
		err = tx.QueryRow(ctx, "SELECT principal_id FROM access_links WHERE token_hash=$1 AND expires_at>now()", digest(link.Token)).Scan(&a.id)
		if errors.Is(err, pgx.ErrNoRows) {
			return 401
		}
		if err != nil {
			return 500
		}
		if status := lockGuest(ctx, tx, a.id); status != 0 {
			return status
		}
		deleted, err := tx.Exec(ctx, "DELETE FROM access_links WHERE token_hash=$1 AND expires_at>now()", digest(link.Token))
		if err != nil {
			return 500
		}
		if deleted.RowsAffected() == 0 {
			return 401
		}
		scope = a.id
	}
	if err != nil {
		return 500
	}
	tag, err := tx.Exec(ctx, `INSERT INTO idempotency_records(scope,actor,key,request_hash)
 VALUES($1,$2,$3,'credential') ON CONFLICT DO NOTHING`, path, scope, digest(r.Header.Get("Idempotency-Key")))
	if err != nil {
		return 500
	}
	if tag.RowsAffected() == 0 {
		return 409
	}
	token := rand.Text()
	ttl := s.sessionTTL
	result := map[string]any{}
	if customer || path == changePassword {
		ttl = min(ttl, 24*time.Hour)
		if remember {
			ttl = 30 * 24 * time.Hour
		}
		result["rememberMe"] = remember
	}
	expires := time.Now().UTC().Add(ttl)
	if path == "/api/v1/guest/links" {
		expires = time.Now().UTC().Add(s.linkTTL)
		_, err = tx.Exec(ctx, "INSERT INTO access_links(token_hash,principal_id,expires_at) VALUES($1,$2,$3)", digest(token), a.id, expires)
		result["url"] = "/resume#" + token
	} else {
		_, err = tx.Exec(ctx, "INSERT INTO access_sessions(token_hash,principal_id,expires_at,started_at,device) VALUES($1,$2,$3,now(),left($4,300))", digest(token), a.id, expires, strings.ToValidUTF8(r.UserAgent(), ""))
		result["token"] = token
	}
	if err == nil && (customer || path == "/api/v1/guest/resume" || path == "/api/v1/guest/sessions") {
		if old, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); ok {
			_, err = tx.Exec(ctx, "DELETE FROM push_devices WHERE session_hash=$1", digest(old))
		}
	}
	if err != nil || tx.Commit(ctx) != nil {
		return 500
	}
	result["expiresAt"] = expires
	return send(w, 201, result)
}

func (s *Service) revoke(w http.ResponseWriter, r *http.Request, a actor) int {
	ctx := r.Context()
	var err error
	if r.URL.Path == "/api/v1/guest/links" {
		_, err = s.db.Exec(ctx, "DELETE FROM access_links WHERE principal_id=$1", a.id)
	} else {
		_, err = s.db.Exec(ctx, "DELETE FROM access_sessions WHERE token_hash=$1", a.hash)
	}
	if err != nil {
		return 500
	}
	w.WriteHeader(204)
	return 0
}
