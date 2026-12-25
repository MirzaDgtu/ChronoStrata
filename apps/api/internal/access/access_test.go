package access

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/MirzaDgtu/ChronoStrata/internal/httpapi"
	"github.com/MirzaDgtu/ChronoStrata/internal/postgres"
	"github.com/MirzaDgtu/ChronoStrata/internal/testdb"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/minio/minio-go/v7"
)

type requestFunc func(method, path, token, key, body string, status int) map[string]any

func setup(t *testing.T) (*Service, requestFunc) {
	t.Setenv("ACCOUNT_MAIL_MODE", "local")
	pool, err := postgres.NewPool(t.Context(), testdb.URL(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	db := stdlib.OpenDBFromPool(pool)
	defer db.Close()
	if err := postgres.Migrate(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	t.Setenv("MAX_UPLOAD_BYTES", "8")
	t.Setenv("ADMIN_EMAIL", "admin@example.org")
	t.Setenv("ADMIN_PASSWORD", "unique-test-credential")
	s, err := New(t.Context(), pool)
	if err != nil {
		t.Fatal(err)
	}
	var logs bytes.Buffer
	router := httpapi.NewRouter(pool, slog.New(slog.NewJSONHandler(&logs, nil)), s.Register)
	return s, func(method, path, token, key, body string, status int) map[string]any {
		t.Helper()
		r := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		if key != "" {
			r.Header.Set("Idempotency-Key", key)
		}
		r.Header.Set("Content-Type", "application/json")
		if strings.HasPrefix(path, "/models") {
			r.Header.Set("Content-Type", "application/octet-stream")
			r.ContentLength = -1
			r.Header.Set("X-Content-SHA256", digest(body))
			r.Header.Set("X-File-Name", "%D0%94%20%2B%201.stl")
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: got %d, want %d", method, path, w.Code, status)
		}
		if (token != "" && strings.Contains(logs.String(), token)) || strings.Contains(logs.String(), "unique-test-credential") {
			t.Fatal("secret in logs")
		}
		var result map[string]any
		if w.Body.Len() > 0 {
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
		}
		return result
	}
}

func TestAccess(t *testing.T) {
	s, call := setup(t)
	guest := call("POST", "/guest/sessions", "", "one", "", 201)["token"].(string)
	issue := func(key string) string {
		link := call("POST", "/guest/links", guest, key, "", 201)["url"].(string)
		_, token, ok := strings.Cut(link, "#")
		if !ok || token == "" {
			t.Fatal("missing fragment")
		}
		return fmt.Sprintf(`{"token":%q}`, token)
	}
	link := issue("a")
	call("POST", "/guest/resume", "", "b", link, 201)
	call("POST", "/guest/resume", "", "c", link, 401)
	link = issue("d")
	call("DELETE", "/guest/links", guest, "", "", 204)
	call("POST", "/guest/resume", "", "e", link, 401)
	link = issue("f")
	if _, err := s.db.Exec(t.Context(), "UPDATE access_links SET expires_at=now()"); err != nil {
		t.Fatal(err)
	}
	call("POST", "/guest/resume", "", "g", link, 401)
	admin := call("POST", "/operator/sessions", "", "h", `{"email":"admin@example.org","password":"unique-test-credential"}`, 201)["token"].(string)
	account := `{"email":"op@example.org","password":"another-test-password","role":"operator"}`
	call("POST", "/operator/staff", guest, "i", account, 403)
	call("POST", "/operator/staff", admin, "j", account, 201)
	call("POST", "/operator/staff", admin, "j", account, 201)
	call("POST", "/operator/staff", admin, "j", strings.Replace(account, "op@", "other@", 1), 409)
	call("POST", "/operator/sessions", "", "bad", `{"email":"op@example.org","password":"incorrect"}`, 401)
	op := call("POST", "/operator/sessions", "", "k", `{"email":"op@example.org","password":"another-test-password"}`, 201)["token"].(string)
	call("POST", "/operator/staff", op, "l", account, 403)
	call("POST", "/guest/links", op, "m", "", 403)
	call("DELETE", "/guest/sessions", guest, "", "", 204)
	call("POST", "/guest/links", guest, "n", "", 401)
}

func TestPrivateUpload(t *testing.T) {
	if os.Getenv("TEST_S3") != "1" {
		t.Skip("set TEST_S3=1 for local MinIO")
	}
	s, call := setup(t)
	s.bucket = "test-" + strings.ToLower(rand.Text())
	if err := s.s3.MakeBucket(t.Context(), s.bucket, minio.MakeBucketOptions{}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		for obj := range s.s3.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{Recursive: true, WithVersions: true}) {
			if obj.Err != nil {
				t.Error(obj.Err)
				return
			}
			if err := s.s3.RemoveObject(ctx, s.bucket, obj.Key, minio.RemoveObjectOptions{VersionID: obj.VersionID}); err != nil {
				t.Error(err)
			}
		}
		if err := s.s3.RemoveBucket(ctx, s.bucket); err != nil {
			t.Error(err)
		}
	})
	a := call("POST", "/guest/sessions", "", "a", "", 201)["token"].(string)
	call("POST", "/models", a, "disabled", "test", 503)
	for obj := range s.s3.ListObjects(t.Context(), s.bucket, minio.ListObjectsOptions{Recursive: true}) {
		t.Errorf("unexpected object with disabled versioning: %s %v", obj.Key, obj.Err)
	}
	if err := s.s3.EnableVersioning(t.Context(), s.bucket); err != nil {
		t.Fatal(err)
	}
	b := call("POST", "/guest/sessions", "", "b", "", 201)["token"].(string)
	call("POST", "/models", a, "large", "123456789", 413)
	m := call("POST", "/models", a, "first", "original", 202)
	path := "/models/" + m["id"].(string)
	link := call("POST", "/guest/links", a, "link", "", 201)["url"].(string)
	_, secret, _ := strings.Cut(link, "#")
	resumed := call("POST", "/guest/resume", "", "resume", fmt.Sprintf(`{"token":%q}`, secret), 201)["token"].(string)
	if got := call("GET", path, resumed, "", "", 200)["fileName"]; got != "Д + 1.stl" {
		t.Fatalf("unexpected filename %v", got)
	}
	library := call("GET", "/models", resumed, "", "", 200)["models"].([]any)
	if len(library) != 1 || library[0].(map[string]any)["versions"].([]any)[0].(map[string]any)["fileName"] != "Д + 1.stl" {
		t.Fatal("missing filename in library")
	}
	call("GET", path, b, "", "", 404)
	call("POST", path+"/versions", b, "other", "new", 404)
	if again := call("POST", "/models", a, "first", "original", 202); again["versionId"] != m["versionId"] {
		t.Fatal("duplicate")
	}
	call("POST", "/models", a, "first", "changed", 409)
	ctx := t.Context()
	var key, version string
	if err := s.db.QueryRow(ctx, "SELECT storage_key,storage_version FROM model_versions WHERE id=$1", m["versionId"]).Scan(&key, &version); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(ctx, "UPDATE model_versions SET sha256='changed' WHERE id=$1", m["versionId"]); err == nil {
		t.Fatal("modified pinned file")
	}
	info, err := s.s3.PutObject(ctx, s.bucket, key, strings.NewReader("changed"), 7, minio.PutObjectOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.verify(ctx, key, version, 8, digest("original")); err != nil {
		t.Fatal(err)
	}
	if err := s.verify(ctx, key, info.VersionID, 8, digest("original")); err == nil {
		t.Fatal("replacement accepted")
	}
	if err := s.Cleanup(ctx, time.Now().Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	if err := s.verify(ctx, key, version, 8, digest("original")); err != nil {
		t.Fatal(err)
	}
	if _, err := s.s3.StatObject(ctx, s.bucket, key, minio.StatObjectOptions{VersionID: info.VersionID}); err == nil {
		t.Fatal("orphan retained")
	}
	newModel := call("POST", path+"/versions", a, "next", "new", 202)
	upper := "/models/" + strings.ToUpper(m["id"].(string)) + "/versions"
	if call("POST", upper, a, "next", "new", 202)["versionId"] != newModel["versionId"] {
		t.Error("duplicate after changing UUID case")
	}
	if call("GET", path, a, "", "", 200)["versionId"] != newModel["versionId"] {
		t.Fatal("wrong version")
	}
	if _, err := s.db.Exec(ctx, "UPDATE model_versions SET state='ready',metadata='{\"parts\":[]}' WHERE id=$1", m["versionId"]); err != nil {
		t.Fatal(err)
	}
	copyPath := "/model-versions/" + m["versionId"].(string) + "/copy"
	call("POST", copyPath, b, "denied", "", 404)
	copied := call("POST", copyPath, a, "copy", "", 202)
	if copied["id"] == m["id"] || copied["state"] != "ready" {
		t.Fatal(copied)
	}
	if call("POST", copyPath, a, "copy", "", 202)["id"] != copied["id"] {
		t.Fatal("duplicate copy")
	}
	if err := s.db.QueryRow(ctx, "SELECT storage_key,storage_version FROM model_versions WHERE id=$1", copied["versionId"]).Scan(&key, &version); err != nil {
		t.Fatal(err)
	}
	if err := s.verify(ctx, key, version, 8, digest("original")); err != nil {
		t.Fatal(err)
	}
}

func TestLimitsAndExpiry(t *testing.T) {
	s, call := setup(t)
	guest := call("POST", "/guest/sessions", "", "key", "", 201)["token"].(string)
	r := httptest.NewRequest("POST", "/api/v1/models", strings.NewReader("data"))
	r.Header.Set("Content-Type", "application/octet-stream")
	r.Header.Set("X-Content-SHA256", digest("different"))
	r.Header.Set("Idempotency-Key", "test")
	r.Header.Set("Authorization", "Bearer "+guest)
	w := httptest.NewRecorder()
	httpapi.NewRouter(s.db, slog.New(slog.DiscardHandler), s.Register).ServeHTTP(w, r)
	if w.Code != 422 {
		t.Fatalf("checksum mismatch status %d", w.Code)
	}
	call("POST", "/guest/sessions", "", "key", "", 409)
	if _, err := s.db.Exec(t.Context(), "UPDATE access_sessions SET expires_at=now()"); err != nil {
		t.Fatal(err)
	}
	call("POST", "/guest/links", guest, "link", "", 401)
	if _, err := s.db.Exec(t.Context(), "UPDATE request_limits SET hits=60"); err != nil {
		t.Fatal(err)
	}
	call("POST", "/guest/sessions", "", "key2", "", 429)
}
