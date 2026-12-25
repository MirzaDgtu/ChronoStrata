package access

import (
	"errors"
	"net/http"
	"net/mail"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

type deliveryDetails struct {
	FullName   string `json:"fullName"`
	Email      string `json:"email"`
	Phone      string `json:"phone"`
	PostalCode string `json:"postalCode"`
	City       string `json:"city"`
	Street     string `json:"street"`
	House      string `json:"house"`
	Flat       string `json:"flat,omitempty"`
}

var (
	recipientName  = regexp.MustCompile(`^[\pL][\pL’'-]*( +[\pL][\pL’'-]*)+$`)
	recipientPhone = regexp.MustCompile(`^(\+7|8)[0-9]{10}$`)
	postalCode     = regexp.MustCompile(`^[0-9]{6}$`)
)

func (d *deliveryDetails) valid() bool {
	for _, field := range []*string{&d.FullName, &d.Email, &d.Phone, &d.PostalCode, &d.City, &d.Street, &d.House, &d.Flat} {
		if strings.IndexFunc(*field, unicode.IsControl) >= 0 || utf8.RuneCountInString(*field) > 254 {
			return false
		}
		*field = strings.TrimSpace(*field)
	}
	address, err := mail.ParseAddress(d.Email)
	phone := strings.NewReplacer(" ", "", "(", "", ")", "", "-", "").Replace(d.Phone)
	return err == nil && address.Address == d.Email && recipientName.MatchString(d.FullName) &&
		recipientPhone.MatchString(phone) && postalCode.MatchString(d.PostalCode) &&
		strings.IndexFunc(d.City, unicode.IsLetter) >= 0 && d.Street != "" && d.House != ""
}

// The session owner is the only lookup key. Guest sessions have no account row.
func (s *Service) profile(w http.ResponseWriter, r *http.Request, a actor) int {
	ctx := r.Context()
	var email string
	var verified bool
	var details *deliveryDetails
	var err error
	if r.Method == http.MethodGet {
		err = s.db.QueryRow(ctx, "SELECT email,delivery,verified_at IS NOT NULL FROM customer_accounts WHERE principal_id=$1", a.id).Scan(&email, &details, &verified)
	} else {
		if r.Method == http.MethodPut {
			details = &deliveryDetails{}
			if !decode(r, details) || !details.valid() {
				return 400
			}
		}
		err = s.db.QueryRow(ctx, "UPDATE customer_accounts SET delivery=$2 WHERE principal_id=$1 RETURNING email,verified_at IS NOT NULL", a.id, details).Scan(&email, &verified)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return 403
	}
	if err != nil {
		return 500
	}
	if r.Method == http.MethodDelete {
		w.WriteHeader(http.StatusNoContent)
		return 0
	}
	return send(w, 200, struct {
		EmailVerified bool             `json:"emailVerified"`
		Email         string           `json:"email"`
		Delivery      *deliveryDetails `json:"delivery,omitempty"`
	}{verified, email, details})
}
