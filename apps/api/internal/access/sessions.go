package access

import (
	"crypto/rand"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
)

// Credentials are returned once. A retry key alone must never grant a session.
func (s *Service) issue(w http.ResponseWriter, r *http.Request, a actor) int {
	ctx := r.Context()
	path := r.URL.Path
	if path == "/api/v1/operator/sessions" {
		var login struct{ Email, Password string }
		if !decode(r, &login) {
			return 400
		}
		var hash []byte
		err := s.db.QueryRow(ctx, "SELECT id,password_hash FROM principals WHERE email=$1", strings.ToLower(strings.TrimSpace(login.Email))).Scan(&a.id, &hash)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return 500
		}
		if errors.Is(err, pgx.ErrNoRows) {
			// Match the cost of a failed password check for an unknown account.
			_, _ = bcrypt.GenerateFromPassword([]byte("unavailable"), bcrypt.DefaultCost)
			return 401
		}
		if bcrypt.CompareHashAndPassword(hash, []byte(login.Password)) != nil {
			return 401
		}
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
	switch path {
	case "/api/v1/guest/sessions":
		err = tx.QueryRow(ctx, "INSERT INTO principals(role) VALUES('guest') RETURNING id").Scan(&a.id)
	case "/api/v1/guest/resume":
		err = tx.QueryRow(ctx, "DELETE FROM access_links WHERE token_hash=$1 AND expires_at>now() RETURNING principal_id", digest(link.Token)).Scan(&a.id)
		if errors.Is(err, pgx.ErrNoRows) {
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
	expires := time.Now().UTC().Add(s.sessionTTL)
	result := map[string]any{}
	if path == "/api/v1/guest/links" {
		expires = time.Now().UTC().Add(s.linkTTL)
		_, err = tx.Exec(ctx, "INSERT INTO access_links(token_hash,principal_id,expires_at) VALUES($1,$2,$3)", digest(token), a.id, expires)
		result["url"] = "/resume#" + token
	} else {
		_, err = tx.Exec(ctx, "INSERT INTO access_sessions(token_hash,principal_id,expires_at) VALUES($1,$2,$3)", digest(token), a.id, expires)
		result["token"] = token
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
