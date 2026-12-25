package access

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Recreate the proof for SMTP retries without putting it in the queue payload.
func (s *Service) mailProof(nonce, purpose string) string {
	mac := hmac.New(sha256.New, s.mailKey)
	mac.Write([]byte(purpose + ":" + nonce))
	sum := mac.Sum(nil)
	if purpose == "reset" {
		return base64.RawURLEncoding.EncodeToString(sum)
	}
	return fmt.Sprintf("%06d", binary.BigEndian.Uint64(sum)%1000000)
}

func (s *Service) proofHash(owner, purpose, proof string) string {
	if purpose == "reset" || s.localMail {
		return digest(proof)
	}
	mac := hmac.New(sha256.New, s.mailKey)
	mac.Write([]byte("check:" + owner + ":" + purpose + ":" + proof))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (s *Service) challenge(ctx context.Context, tx pgx.Tx, a actor, purpose string) int {
	nonce := uuid.NewString()
	proof := s.mailProof(nonce, purpose)
	var local any
	if s.localMail {
		local = proof
	}
	var session any
	if purpose == "change" {
		session = a.hash
	}
	tag, err := tx.Exec(ctx, `INSERT INTO account_challenges AS c(owner_id,purpose,nonce,proof_hash,session_hash,local_proof,expires_at)
 VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '10 minutes')
 ON CONFLICT(owner_id,purpose) DO UPDATE SET nonce=excluded.nonce,proof_hash=excluded.proof_hash,
 session_hash=excluded.session_hash,local_proof=excluded.local_proof,attempts=0,
 created_at=excluded.created_at,expires_at=excluded.expires_at,next_delivery=now()
 WHERE c.created_at <= clock_timestamp()-interval '1 minute'`, a.id, purpose, nonce, s.proofHash(a.id, purpose, proof), session, local)
	if err != nil {
		return 500
	}
	if tag.RowsAffected() == 0 && purpose != "reset" {
		return 429
	}
	return 0
}

func lockCustomer(ctx context.Context, tx pgx.Tx, a actor) int {
	var id string
	err := tx.QueryRow(ctx, `SELECT principal_id FROM customer_accounts WHERE principal_id=$1 FOR UPDATE`, a.id).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 403
	}
	if err != nil {
		return 500
	}
	err = tx.QueryRow(ctx, `SELECT principal_id FROM access_sessions WHERE token_hash=$1 AND principal_id=$2 AND expires_at>clock_timestamp() FOR SHARE`, a.hash, a.id).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 401
	}
	if err != nil {
		return 500
	}
	return 0
}

// Must precede any other writes. Commit only the failed attempt on mismatch.
func (s *Service) consumeCode(ctx context.Context, tx pgx.Tx, a actor, purpose, code string) int {
	if status := lockCustomer(ctx, tx, a); status != 0 {
		return status
	}
	if len(code) != 6 {
		return 400
	}
	var ok bool
	err := tx.QueryRow(ctx, `UPDATE account_challenges SET attempts=attempts+1 WHERE owner_id=$1 AND purpose=$2
 AND (session_hash IS NULL OR session_hash=$3) AND attempts<5 AND expires_at>clock_timestamp()
 RETURNING proof_hash=$4`, a.id, purpose, a.hash, s.proofHash(a.id, purpose, code)).Scan(&ok)
	if errors.Is(err, pgx.ErrNoRows) {
		return 400
	}
	if err != nil {
		return 500
	}
	if !ok {
		if tx.Commit(ctx) != nil {
			return 500
		}
		return 400
	}
	_, err = tx.Exec(ctx, "DELETE FROM account_challenges WHERE owner_id=$1 AND purpose=$2", a.id, purpose)
	if err != nil {
		return 500
	}
	return 0
}

func (s *Service) security(w http.ResponseWriter, r *http.Request, a actor) int {
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return 500
	}
	defer tx.Rollback(ctx)
	status := 204
	switch strings.TrimPrefix(r.URL.Path, "/api/v1/customer/") {
	case "recovery":
		var in struct{ Email string }
		if !decode(r, &in) || len(in.Email) > 254 || !strings.Contains(in.Email, "@") {
			return 400
		}
		status = 202
		err = tx.QueryRow(ctx, "SELECT principal_id FROM customer_accounts WHERE email=$1 FOR UPDATE", strings.ToLower(strings.TrimSpace(in.Email))).Scan(&a.id)
		if err == nil {
			if n := s.challenge(ctx, tx, a, "reset"); n != 0 {
				return n
			}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return 500
		}
	case "reset":
		var in struct{ Token, Password string }
		if !decode(r, &in) || !validCustomerPassword(in.Password) || len(in.Token) != 43 {
			return 400
		}
		key := digest(in.Token)
		err = tx.QueryRow(ctx, `SELECT principal_id FROM customer_accounts JOIN account_challenges ON owner_id=principal_id
 WHERE purpose='reset' AND proof_hash=$1 AND expires_at>clock_timestamp() FOR UPDATE OF customer_accounts`, key).Scan(&a.id)
		if errors.Is(err, pgx.ErrNoRows) {
			return 400
		}
		if err != nil {
			return 500
		}
		tag, err := tx.Exec(ctx, "DELETE FROM account_challenges WHERE owner_id=$1 AND purpose='reset' AND proof_hash=$2 AND expires_at>clock_timestamp()", a.id, key)
		if err != nil {
			return 500
		}
		if tag.RowsAffected() != 1 {
			return 400
		}
		hash, err := hashPassword(ctx, in.Password)
		if err != nil {
			return 500
		}
		// An unverified account may have been created by someone else.
		if _, err = tx.Exec(ctx, "DELETE FROM customer_identities USING customer_accounts WHERE owner_id=principal_id AND principal_id=$1 AND verified_at IS NULL", a.id); err != nil {
			return 500
		}
		if _, err = tx.Exec(ctx, "UPDATE customer_accounts SET password_hash=$2 WHERE principal_id=$1", a.id, hash); err != nil {
			return 500
		}
		if _, err = tx.Exec(ctx, "DELETE FROM access_sessions WHERE principal_id=$1", a.id); err != nil {
			return 500
		}
	case "verify":
		var in struct{ Code string }
		if !decode(r, &in) {
			return 400
		}
		if n := s.consumeCode(ctx, tx, a, "verify", in.Code); n != 0 {
			return n
		}
		if _, err = tx.Exec(ctx, "UPDATE customer_accounts SET verified_at=now() WHERE principal_id=$1", a.id); err != nil {
			return 500
		}
	case "verification", "password-code":
		if n := lockCustomer(ctx, tx, a); n != 0 {
			return n
		}
		purpose := "verify"
		if strings.HasSuffix(r.URL.Path, "password-code") {
			purpose = "change"
		}
		if n := s.challenge(ctx, tx, a, purpose); n != 0 {
			return n
		}
		status = 202
	case "revoke":
		var in struct{ ID string }
		if !decode(r, &in) || in.ID == "" {
			return 400
		}
		if n := lockCustomer(ctx, tx, a); n != 0 {
			return n
		}
		tag, err := tx.Exec(ctx, `DELETE FROM access_sessions WHERE principal_id=$1 AND token_hash<>$2 AND ($3='others' OR public_id::text=$3)`, a.id, a.hash, in.ID)
		if err != nil {
			return 500
		}
		if tag.RowsAffected() == 0 && in.ID != "others" {
			return 404
		}
	default:
		return 404
	}
	if tx.Commit(ctx) != nil {
		return 500
	}
	w.WriteHeader(status)
	return 0
}

func (s *Service) devices(w http.ResponseWriter, r *http.Request, a actor) int {
	rows, err := s.db.Query(r.Context(), `SELECT public_id::text,device,started_at,expires_at,token_hash=$2 AS current
 FROM access_sessions JOIN customer_accounts USING(principal_id) WHERE principal_id=$1 AND expires_at>now() ORDER BY started_at DESC NULLS LAST`, a.id, a.hash)
	if err != nil {
		return 500
	}
	items, err := pgx.CollectRows(rows, pgx.RowToMap)
	if err != nil {
		return 500
	}
	if len(items) == 0 {
		return 403
	}
	return send(w, 200, map[string]any{"items": items})
}
