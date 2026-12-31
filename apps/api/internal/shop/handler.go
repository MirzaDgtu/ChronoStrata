// Package shop implements the local pilot. Checkout is only available in test mode.
package shop

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Route struct {
	Path, Role string
	Status     int
	run        func(*request) (any, error)
}

func Routes() []Route {
	return []Route{
		{"/model-versions/{id}/confirm", "guest", 200, confirm},
		{"/operator/printers", "administrator", 201, createPrinter},
		{"/operator/materials", "administrator", 200, listMaterials},
		{"/operator/materials", "administrator", 201, saveMaterial},
		{"/operator/materials/{id}", "administrator", 200, saveMaterial},
		{"/operator/profiles", "administrator", 201, createProfile},
		{"/operator/spools", "administrator", 201, createSpool},
		{"/operator/tariffs", "administrator", 201, createTariff},
		{"/quotes", "guest", 202, createQuote},
		{"/quotes/{id}/delivery-options", "guest", 200, deliveryOptions},
		{"/quotes/{id}/delivery-selection", "guest", 201, selectDelivery},
		{"/quotes/{id}", "guest", 200, readQuote},
		{"/operator/quotes/{id}", "staff", 200, readQuote},
		{"/sandbox/confirm", "", 200, confirmSandbox},
		{"/quote-versions/{id}", "guest", 200, readQuote},
		{"/operator/quotes/{id}/reject", "staff", 200, reject},
		{"/operator/quotes/{id}/review", "staff", 200, review},
		{"/operator/quotes/{id}/versions", "staff", 201, review},
		{"/operator/reservations", "staff", 201, reserve},
		{"/operator/reservations/{id}/release", "staff", 200, release},
		{"/quote-versions/{id}/accept", "guest", 200, accept},
		{"/checkout", "guest", 201, checkout},
		{"/orders/{id}", "guest", 200, readOrder},
		{"/orders", "guest", 200, listOrders},
		{"/operator/shipments/{id}/claims", "staff", 202, claimShipment},
		{"/operator/shipments/{id}/handover", "staff", 202, handover},
		{"/operator/shipments/{id}/delivered", "staff", 200, delivered},
		{"/operator/orders/{id}", "staff", 200, readOrder},
		{"/orders/{id}/cancel", "guest", 200, cancel},
		{"/operator/orders/{id}/cancel", "staff", 200, cancel},
		{"/sandbox/payments/{id}", "guest", 200, pay},
		{"/payments/webhook", "", 202, webhook},
		{"/operator/payments/{id}/reconcile", "staff", 202, reconcile},
		{"/operator/payments/{id}/refunds", "staff", 202, refund},
		{"/operator/jobs", "staff", 201, assign},
		{"/operator/jobs/{id}/attempts", "staff", 201, attempt},
		{"/operator/orders/{id}/quality", "staff", 200, quality},
		{"/operator/shipments", "staff", 201, ship},
		{"/operator/shipments/{id}/tracking", "staff", 200, track},
		{"/operator/orders/{id}/delay", "staff", 200, delay},
		{"/operator/dashboard", "staff", 200, dashboard},
		{"/catalog", "guest", 200, catalog},
	}
}
func (op Route) Method() string {
	if op.Path == "/operator/materials" && op.Status == 200 {
		return "GET"
	}
	switch op.Path {
	case "/quotes/{id}", "/operator/quotes/{id}", "/quote-versions/{id}", "/orders", "/orders/{id}", "/operator/orders/{id}", "/operator/dashboard", "/catalog":
		return "GET"
	}
	return "POST"
}

type object = map[string]any
type request struct {
	key                          string
	delivery                     deliveryCall
	ctx                          context.Context
	tx                           pgx.Tx
	id, user, role, path, reason string
	body                         []byte
}

var (
	unverified  = errors.New("email verification required")
	invalid     = errors.New("invalid request")
	conflict    = errors.New("state conflict")
	unavailable = errors.New("ordering paused")
)

func parse[T any](r *request) (T, error) {
	var in T
	d := json.NewDecoder(bytes.NewReader(r.body))
	d.DisallowUnknownFields()
	if d.Decode(&in) != nil || d.Decode(new(any)) != io.EOF {
		return in, invalid
	}
	return in, nil
}
func (r *request) row(sql string, args ...any) pgx.Row { return r.tx.QueryRow(r.ctx, sql, args...) }
func (r *request) exec(sql string, args ...any) error {
	_, err := r.tx.Exec(r.ctx, sql, args...)
	return err
}
func (r *request) resource(sql string, args ...any) (any, error) {
	var id string
	err := r.row(sql, args...).Scan(&id)
	return object{"id": id}, err
}
func hash(b []byte) string { sum := sha256.Sum256(b); return hex.EncodeToString(sum[:]) }

func (op Route) Execute(pool *pgxpool.Pool, req *http.Request, user, role string) (any, int) {
	if op.Path != "/model-versions/{id}/confirm" && os.Getenv("PILOT_MODE") != "test" {
		return nil, 503
	}
	r := &request{ctx: req.Context(), id: chi.URLParam(req, "id"), path: op.Path, user: user, role: role}
	if r.id != "" {
		id, err := uuid.Parse(r.id)
		if err != nil {
			return nil, 400
		}
		r.id = id.String()
	}
	limit := 65536
	if op.Path == "/quotes" {
		limit += 4 * ((500_000 + 2) / 3)
	}
	body, err := io.ReadAll(io.LimitReader(req.Body, int64(limit+1)))
	if err != nil || len(body) > limit {
		return nil, 400
	}
	if op.Path == "/payments/webhook" {
		secret := os.Getenv("TEST_PAYMENT_SECRET")
		sig, err := hex.DecodeString(req.Header.Get("X-Signature"))
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write(body)
		if len(secret) < 32 || err != nil || !hmac.Equal(mac.Sum(nil), sig) {
			return nil, 401
		}
	}
	r.body = body
	var result any
	run := func() (any, error) {
		value, err := op.run(r)
		if q, ok := value.(quote); ok && role == "guest" {
			q.Plan.Costs = nil
			value = q
		}
		return value, err
	}
	originalID := r.id
	execute := func() error {
		r.id, r.body = originalID, body
		return pgx.BeginFunc(r.ctx, pool, func(tx pgx.Tx) error {
			r.tx = tx
			if req.Method == "GET" {
				var err error
				result, err = run()
				return err
			}
			actor := role
			if actor == "guest" {
				actor = "customer"
			} else if actor == "" {
				actor = "provider"
			}
			var reason struct{ Reason string }
			_ = json.Unmarshal(body, &reason)
			r.reason = strings.TrimSpace(reason.Reason)
			if err := r.exec("SELECT set_config('pilot.actor',$1,true),set_config('pilot.reason',$2,true)", actor, r.reason); err != nil {
				return err
			}
			scope := op.Path + ":" + r.id
			key := hash([]byte(req.Header.Get("Idempotency-Key")))
			r.key = key
			tag, err := tx.Exec(r.ctx, `INSERT INTO idempotency_records(scope,actor,key,request_hash)
 VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, scope, user, key, hash(body))
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				var expected string
				var snapshot json.RawMessage
				if err := r.row("SELECT request_hash,response_snapshot FROM idempotency_records WHERE scope=$1 AND actor=$2 AND key=$3", scope, user, key).Scan(&expected, &snapshot); err != nil {
					return err
				}
				if expected != hash(body) {
					return conflict
				}
				result = snapshot
				return nil
			}
			result, err = run()
			if err != nil {
				return err
			}
			if err = r.exec("UPDATE idempotency_records SET response_snapshot=$4 WHERE scope=$1 AND actor=$2 AND key=$3", scope, user, key, result); err != nil {
				return err
			}
			return r.exec(`INSERT INTO pilot_audit(actor_id,operation,resource_id,reason)
 VALUES(NULLIF($1,'')::uuid,$2,COALESCE(NULLIF($3,'')::uuid,($4::jsonb->>'id')::uuid),$5)`, user, op.Path, r.id, result, r.reason)
		})
	}
	err = execute()
	if errors.Is(err, needRPC) {
		r.tx = nil
		if err = r.finishRPC(); err == nil {
			err = execute()
		}
	}
	if err == nil {
		return result, op.Status
	}
	var pgErr *pgconn.PgError
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil, 404
	case errors.Is(err, unverified):
		return nil, 403
	case errors.Is(err, invalid):
		return nil, 422
	case errors.Is(err, conflict):
		return nil, 409
	case errors.Is(err, unavailable):
		return nil, 503
	case errors.As(err, &pgErr):
		switch pgErr.Code {
		case "23505", "23P01", "40001", "40P01":
			return nil, 409
		case "22P02", "23514", "23503", "22003":
			return nil, 422
		}
		slog.Error("database operation failed", "route", op.Path, "sqlstate", pgErr.Code)
	default:
		slog.Error("pilot operation failed", "route", op.Path)
	}
	return nil, 500
}
