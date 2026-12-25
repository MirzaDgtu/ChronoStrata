package access

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/MirzaDgtu/ChronoStrata/internal/shop"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

type Service struct {
	oauthClient                    *http.Client
	db                             *pgxpool.Pool
	mailKey                        []byte
	localMail                      bool
	s3                             *minio.Client
	bucket                         string
	maxBytes                       int64
	sessionTTL, linkTTL, orphanTTL time.Duration
	uploads                        chan struct{}
}

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

func New(ctx context.Context, db *pgxpool.Pool) (*Service, error) {
	s := &Service{db: db, bucket: env("S3_BUCKET", "models"), uploads: make(chan struct{}, 4)}
	s.oauthClient = &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	if err := s.configureMail(); err != nil {
		return nil, err
	}
	var err error
	s.maxBytes, err = strconv.ParseInt(env("MAX_UPLOAD_BYTES", "33554432"), 10, 64)
	if err != nil || s.maxBytes < 1 || s.maxBytes > 128<<20 {
		return nil, errors.New("invalid MAX_UPLOAD_BYTES")
	}
	for _, opt := range []struct {
		name, def string
		dst       *time.Duration
	}{
		{"SESSION_TTL", "24h", &s.sessionTTL}, {"LINK_TTL", "15m", &s.linkTTL}, {"ORPHAN_TTL", "24h", &s.orphanTTL},
	} {
		*opt.dst, err = time.ParseDuration(env(opt.name, opt.def))
		if err != nil || *opt.dst < time.Second {
			return nil, errors.New("invalid " + opt.name)
		}
	}
	endpoint := env("S3_ENDPOINT", "127.0.0.1:59000")
	local := endpoint == "127.0.0.1:59000"
	user, pass := os.Getenv("S3_ACCESS_KEY"), os.Getenv("S3_SECRET_KEY")
	if local && user == "" && pass == "" {
		user, pass = "chronostrata", "chronostrata-local"
	}
	if user == "" || pass == "" {
		return nil, errors.New("S3 credentials required")
	}
	tls, err := strconv.ParseBool(env("S3_TLS", strconv.FormatBool(!local)))
	if err != nil {
		return nil, errors.New("invalid S3_TLS")
	}
	s.s3, err = minio.New(endpoint, &minio.Options{Creds: credentials.NewStaticV4(user, pass, ""), Secure: tls})
	if err != nil {
		return nil, errors.New("invalid S3 configuration")
	}
	email, password := os.Getenv("ADMIN_EMAIL"), os.Getenv("ADMIN_PASSWORD")
	if email != "" || password != "" {
		a := account{Email: email, Password: password, Role: "administrator"}
		if _, err := s.createAccount(ctx, a, ""); err != nil {
			return nil, errors.New("cannot bootstrap administrator")
		}
	}
	return s, nil
}

func digest(str string) string {
	sum := sha256.Sum256([]byte(str))
	return hex.EncodeToString(sum[:])
}

type actor struct{ id, role, hash string }
type endpoint func(http.ResponseWriter, *http.Request, actor) int

func (s *Service) Register(r chi.Router) {
	r.Get("/operator/orders/{id}/model", s.handle("staff", s.exportPart))
	r.Get("/sandbox/pay", shop.Page)
	for _, op := range shop.Routes() {
		r.Method(op.Method(), op.Path, s.handle(op.Role, func(w http.ResponseWriter, req *http.Request, a actor) int {
			result, status := op.Execute(s.db, req, a.id, a.role)
			if status >= 400 {
				return status
			}
			return send(w, status, result)
		}))
	}
	r.Post("/guest/sessions", s.handle("", s.issue))
	r.Get("/customer/prints", s.handle("guest", s.prints))
	r.Get("/customer/prints/{id}", s.handle("guest", s.prints))
	r.Put("/customer/prints/{id}", s.handle("guest", s.prints))
	r.Delete("/customer/prints/{id}", s.handle("guest", s.prints))
	r.Post("/model-versions/{id}/copy", s.handle("guest", s.copyVersion))
	r.Get("/customer/notifications", s.handle("guest", s.notifications))
	r.Get("/customer/notifications/before/{id}", s.handle("guest", s.notifications))
	r.Put("/customer/notifications", s.handle("guest", s.notifications))
	r.Put("/customer/notifications/read/{id}", s.handle("guest", s.notifications))
	r.Put("/customer/push", s.handle("guest", s.notifications))
	r.Delete("/customer/push", s.handle("guest", s.notifications))
	r.Get("/customer/profile", s.handle("guest", s.profile))
	r.Put("/customer/profile", s.handle("guest", s.profile))
	r.Delete("/customer/profile", s.handle("guest", s.profile))
	for _, path := range []string{"verify", "verification", "password-code", "revoke"} {
		r.Post("/customer/"+path, s.handle("guest", s.security))
	}
	r.Post("/customer/reset", s.handle("", s.security))
	r.Post("/customer/recovery", s.handle("", s.security))
	r.Get("/customer/providers", s.handle("", s.providers))
	r.Post("/customer/oauth", s.handle("", s.beginLogin))
	r.Post("/customer/link", s.handle("guest", s.beginLogin))
	r.Post("/customer/exchange", s.handle("", s.exchange))
	r.Get("/customer/devices", s.handle("guest", s.devices))
	r.Post("/customer/register", s.handle("guest", s.issue))
	r.Post("/customer/password", s.handle("guest", s.issue))
	r.Post("/customer/sessions", s.handle("", s.issue))
	r.Post("/operator/sessions", s.handle("", s.issue))
	r.Post("/guest/resume", s.handle("", s.issue))
	r.Post("/guest/links", s.handle("guest", s.issue))
	r.Delete("/guest/links", s.handle("guest", s.revoke))
	r.Delete("/guest/sessions", s.handle("guest", s.revoke))
	r.Delete("/operator/sessions", s.handle("staff", s.revoke))
	r.Post("/operator/staff", s.handle("administrator", s.staff))
	r.Put("/model-versions/{id}/colors", s.handle("guest", s.saveColors))
	r.Get("/models", s.handle("guest", s.library))
	r.Post("/models", s.handle("guest", s.upload))
	r.Post("/models/{id}/versions", s.handle("guest", s.upload))
	r.Get("/models/{id}", s.handle("guest", s.model))
}

func send(w http.ResponseWriter, status int, value any) int {
	if status >= 400 {
		w.Header().Set("Content-Type", "application/problem+json")
	} else {
		w.Header().Set("Content-Type", "application/json")
	}
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
	return 0
}

func decode(r *http.Request, v any) bool { return decodeLimit(r, v, 4096) }
func decodeLimit(r *http.Request, v any, limit int64) bool {
	ct, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if ct != "application/json" {
		return false
	}
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, limit))
	dec.DisallowUnknownFields()
	return dec.Decode(v) == nil && dec.Decode(new(any)) == io.EOF
}

func (s *Service) handle(role string, fn endpoint) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		ctx, cancel := context.WithTimeout(r.Context(), 25*time.Second)
		defer cancel()
		r = r.WithContext(ctx)
		status := s.dispatch(w, r, role, fn)
		if status >= 400 {
			title := http.StatusText(status)
			send(w, status, map[string]any{"status": status, "title": title, "code": strings.ToLower(strings.ReplaceAll(title, " ", "_"))})
		}
	}
}

func (s *Service) dispatch(w http.ResponseWriter, r *http.Request, role string, fn endpoint) int {
	ctx := r.Context()
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	var hits int
	err := s.db.QueryRow(ctx, `
 INSERT INTO request_limits AS l(client,until_at,hits) VALUES($1,now()+interval '1 minute',1)
 ON CONFLICT(client) DO UPDATE SET
 hits=CASE WHEN l.until_at<=now() THEN 1 ELSE l.hits+1 END,
 until_at=CASE WHEN l.until_at<=now() THEN excluded.until_at ELSE l.until_at END
 RETURNING hits`, digest(host)).Scan(&hits)
	if err != nil {
		return 500
	}
	if hits > 60 {
		return 429
	}
	if r.Method == "POST" {
		if key := r.Header.Get("Idempotency-Key"); key == "" || len(key) > 200 {
			return 400
		}
	}
	var a actor
	if role != "" {
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || token == "" {
			return 401
		}
		a.hash = digest(token)
		err := s.db.QueryRow(ctx, `SELECT p.id,p.role FROM access_sessions s JOIN principals p ON p.id=s.principal_id
 WHERE s.token_hash=$1 AND s.expires_at>now()`, a.hash).Scan(&a.id, &a.role)
		if errors.Is(err, pgx.ErrNoRows) {
			return 401
		}
		if err != nil {
			return 500
		}
		if a.role != role && !(role == "staff" && a.role != "guest") {
			return 403
		}
	}
	return fn(w, r, a)
}

type account struct{ Email, Password, Role string }

func (s *Service) createAccount(ctx context.Context, a account, key string) (string, error) {
	email := strings.ToLower(strings.TrimSpace(a.Email))
	if !strings.Contains(email, "@") || !validPassword(a.Password) || (a.Role != "operator" && a.Role != "administrator") {
		return "", errAccount
	}
	hash, err := hashPassword(ctx, a.Password)
	if err != nil {
		return "", err
	}
	var id string
	err = s.db.QueryRow(ctx, `INSERT INTO principals(email,password_hash,role,creation_key)
 VALUES($1,$2,$3,NULLIF($4,'')) ON CONFLICT DO NOTHING RETURNING id`, email, hash, a.Role, key).Scan(&id)
	if !errors.Is(err, pgx.ErrNoRows) {
		return id, err
	}
	if key == "" {
		err = s.db.QueryRow(ctx, "SELECT id FROM principals WHERE email=$1 AND role='administrator'", email).Scan(&id)
	} else {
		err = s.db.QueryRow(ctx, "SELECT id,password_hash FROM principals WHERE creation_key=$1 AND email=$2 AND role=$3", key, email, a.Role).Scan(&id, &hash)
		if err == nil && !matchesPassword(ctx, hash, a.Password) {
			return "", pgx.ErrNoRows
		}
	}
	return id, err
}

var errAccount = errors.New("invalid account")

func (s *Service) staff(w http.ResponseWriter, r *http.Request, admin actor) int {
	var a account
	if !decode(r, &a) {
		return 400
	}
	id, err := s.createAccount(r.Context(), a, digest(admin.id+":"+r.Header.Get("Idempotency-Key")))
	if errors.Is(err, errAccount) {
		return 400
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return 409
	}
	if err != nil {
		return 500
	}
	return send(w, 201, map[string]string{"id": id})
}
