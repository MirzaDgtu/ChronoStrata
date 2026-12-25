package access

import (
	"context"
	"errors"
	"net/mail"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

type login struct{ Email, Password string }

func (l login) validRegistration() bool {
	addr, err := mail.ParseAddress(l.Email)
	return err == nil && addr.Address == l.Email && len(l.Email) <= 254 &&
		validCustomerPassword(l.Password)
}

func validCustomerPassword(password string) bool {
	return utf8.RuneCountInString(password) >= 8 && len(password) <= 256
}

func (s *Service) authenticate(ctx context.Context, a *actor, l login, staff bool) ([]byte, int) {
	query := "SELECT principal_id,password_hash FROM customer_accounts WHERE email=$1"
	if staff {
		query = "SELECT id,password_hash FROM principals WHERE email=$1 AND role IN ('operator','administrator')"
	}
	var hash []byte
	err := s.db.QueryRow(ctx, query, l.Email).Scan(&a.id, &hash)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, 500
	}
	if !matchesPassword(ctx, hash, l.Password) {
		return nil, 401
	}
	if staff && strings.HasPrefix(string(hash), "$2") {
		upgraded, err := hashPassword(ctx, l.Password)
		if err != nil {
			return nil, 500
		}
		if _, err = s.db.Exec(ctx, "UPDATE principals SET password_hash=$1 WHERE id=$2 AND password_hash=$3", upgraded, a.id, hash); err != nil {
			return nil, 500
		}
	}
	return hash, 0
}

func replacePassword(ctx context.Context, tx pgx.Tx, a actor, hash []byte) int {
	tag, err := tx.Exec(ctx, "UPDATE customer_accounts SET password_hash=$2 WHERE principal_id=$1", a.id, hash)
	if err != nil {
		return 500
	}
	if tag.RowsAffected() == 0 {
		return 403
	}
	// Recheck the authorizing session under the account lock. Returning an
	// error rolls back the password update as well as session revocation.
	tag, err = tx.Exec(ctx, "DELETE FROM access_sessions WHERE principal_id=$1 AND token_hash=$2 AND expires_at>clock_timestamp()", a.id, a.hash)
	if err != nil {
		return 500
	}
	if tag.RowsAffected() == 0 {
		return 401
	}
	if _, err = tx.Exec(ctx, "DELETE FROM access_sessions WHERE principal_id=$1", a.id); err != nil {
		return 500
	}
	return 0
}

// Serialize guest credentials and conversion on the same owner. A concurrent
// resume or link request must not grant access after registration.
func lockGuest(ctx context.Context, tx pgx.Tx, id string) int {
	var registered bool
	if _, err := tx.Exec(ctx, "SELECT id FROM principals WHERE id=$1 FOR UPDATE", id); err != nil {
		return 500
	}
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM customer_accounts WHERE principal_id=$1)", id).Scan(&registered); err != nil {
		return 500
	}
	if registered {
		return 403
	}
	return 0
}

func registerCustomer(ctx context.Context, tx pgx.Tx, a actor, email string, hash []byte) int {
	tag, err := tx.Exec(ctx, `INSERT INTO customer_accounts(principal_id,email,password_hash)
 SELECT principal_id,$2,$3 FROM access_sessions WHERE token_hash=$1 AND expires_at>now()
 ON CONFLICT DO NOTHING`, a.hash, email, hash)
	if err != nil {
		return 500
	}
	if tag.RowsAffected() == 0 {
		return 409
	}
	if _, err = tx.Exec(ctx, "DELETE FROM access_links WHERE principal_id=$1", a.id); err != nil {
		return 500
	}
	if _, err = tx.Exec(ctx, "DELETE FROM access_sessions WHERE principal_id=$1", a.id); err != nil {
		return 500
	}
	return 0
}
