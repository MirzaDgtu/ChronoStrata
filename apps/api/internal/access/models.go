package access

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"

	"github.com/MirzaDgtu/ChronoStrata/internal/postgres"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/minio/minio-go/v7"
)

type model struct {
	PrintColors json.RawMessage `json:"printColors,omitempty"`
	FileName    string          `json:"fileName,omitempty"`
	Geometry    json.RawMessage `json:"geometry,omitempty"`
	ID          string          `json:"id"`
	VersionID   string          `json:"versionId"`
	State       string          `json:"state"`
}

func (s *Service) model(w http.ResponseWriter, r *http.Request, a actor) int {
	var m model
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		return 400
	}
	err = s.db.QueryRow(r.Context(), `
 SELECT f.id,v.id,v.state,v.metadata,v.file_name,v.print_colors FROM model_files f JOIN model_versions v ON v.model_file_id=f.id
 WHERE f.id=$1 AND f.owner_id=$2 ORDER BY v.version DESC LIMIT 1`, id.String(), a.id).Scan(&m.ID, &m.VersionID, &m.State, &m.Geometry, &m.FileName, &m.PrintColors)
	if errors.Is(err, pgx.ErrNoRows) {
		return 404
	}
	if err != nil {
		return 500
	}
	return send(w, 200, m)
}

func (s *Service) upload(w http.ResponseWriter, r *http.Request, a actor) int {
	id := chi.URLParam(r, "id")
	if id != "" {
		parsed, err := uuid.Parse(id)
		if err != nil {
			return 400
		}
		id = parsed.String()
	}
	name, ok := uploadName(r.Header.Get("X-File-Name"))
	if !ok {
		return 400
	}
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if media != "application/octet-stream" {
		return 400
	}
	select {
	case s.uploads <- struct{}{}:
		defer func() { <-s.uploads }()
	default:
		return 429
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, s.maxBytes))
	var limit *http.MaxBytesError
	if errors.As(err, &limit) {
		return 413
	}
	if err != nil || len(data) == 0 {
		return 400
	}
	sum := sha256.Sum256(data)
	hash := hex.EncodeToString(sum[:])
	if given := r.Header.Get("X-Content-SHA256"); given != "" && !strings.EqualFold(given, hash) {
		return 422
	}

	return s.storeModel(w, r, a, id, name, data, hash, "")
}

// A private copy keeps the original part IDs and mesh ordering for face paint.
func (s *Service) copyVersion(w http.ResponseWriter, r *http.Request, a actor) int {
	source, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		return 400
	}
	ctx := r.Context()
	var key, version, hash, name string
	var size int64
	err = s.db.QueryRow(ctx, `SELECT storage_key,storage_version,sha256,file_name,size_bytes FROM model_versions v
 JOIN model_files f ON f.id=v.model_file_id WHERE v.id=$1 AND f.owner_id=$2
 AND v.state IN ('ready','awaiting_confirmation')`, source, a.id).Scan(&key, &version, &hash, &name, &size)
	if errors.Is(err, pgx.ErrNoRows) {
		return 404
	}
	if err != nil {
		return 500
	}
	if size < 1 || size > s.maxBytes {
		return 413
	}
	select {
	case s.uploads <- struct{}{}:
		defer func() { <-s.uploads }()
	default:
		return 429
	}
	obj, err := s.s3.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{VersionID: version})
	if err != nil {
		return 503
	}
	defer obj.Close()
	data, err := io.ReadAll(io.LimitReader(obj, size+1))
	sum := sha256.Sum256(data)
	if err != nil || int64(len(data)) != size || hex.EncodeToString(sum[:]) != hash {
		return 503
	}
	return s.storeModel(w, r, a, "", name, data, hash, source.String())
}

func (s *Service) storeModel(w http.ResponseWriter, r *http.Request, a actor, id, name string, data []byte, hash, source string) int {
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return 500
	}
	defer tx.Rollback(ctx)
	requestHash := hash
	if name != "" {
		requestHash = digest(hash + ":" + name)
	}
	scope := "upload:" + id
	if source != "" {
		scope = "copy:" + source
	}
	key := digest(r.Header.Get("Idempotency-Key"))
	tag, err := tx.Exec(ctx, `INSERT INTO idempotency_records(scope,actor,key,request_hash)
 VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, scope, a.id, key, requestHash)
	if err != nil {
		return 500
	}
	var m model
	if tag.RowsAffected() == 0 {
		var previous string
		err := tx.QueryRow(ctx, `SELECT request_hash,response_snapshot FROM idempotency_records
 WHERE scope=$1 AND actor=$2 AND key=$3`, scope, a.id, key).Scan(&previous, &m)
		if err != nil {
			return 500
		}
		if previous != requestHash {
			return 409
		}
		return send(w, 202, m)
	}
	if id == "" {
		err = tx.QueryRow(ctx, "INSERT INTO model_files(owner_id) VALUES($1) RETURNING id", a.id).Scan(&m.ID)
	} else {
		err = tx.QueryRow(ctx, "SELECT id FROM model_files WHERE id=$1 AND owner_id=$2 FOR UPDATE", id, a.id).Scan(&m.ID)
		if errors.Is(err, pgx.ErrNoRows) {
			return 404
		}
	}
	if err != nil {
		return 500
	}

	// Only a committed model_versions row promotes this private object to a file.
	versioning, err := s.s3.GetBucketVersioning(ctx, s.bucket)
	if err != nil || !versioning.Enabled() || len(versioning.ExcludedPrefixes) > 0 {
		return 503
	}
	var prefix string
	if err := tx.QueryRow(ctx, "SELECT prefix FROM storage_namespace").Scan(&prefix); err != nil {
		return 500
	}
	object := prefix + rand.Text()
	if err := lockObject(ctx, tx, object); err != nil {
		return 500
	}
	size := int64(len(data))
	info, err := s.s3.PutObject(ctx, s.bucket, object, bytes.NewReader(data), size, minio.PutObjectOptions{
		ContentType: "application/octet-stream", DisableMultipart: true, SendContentMd5: true,
	})
	if err != nil || info.VersionID == "" || info.VersionID == "null" {
		return 503
	}
	if err := s.verify(ctx, object, info.VersionID, size, hash); err != nil {
		return 503
	}
	m.State = "uploaded"
	m.FileName = name
	err = tx.QueryRow(ctx, `INSERT INTO model_versions(model_file_id,version,state,storage_key,storage_version,size_bytes,sha256,file_name)
 SELECT $1,coalesce(max(version),0)+1,'uploaded',$2,$3,$4,$5,$6 FROM model_versions WHERE model_file_id=$1
 RETURNING id`, m.ID, object, info.VersionID, size, hash, name).Scan(&m.VersionID)
	if err != nil {
		return 500
	}
	if id != "" {
		_, err = tx.Exec(ctx, `UPDATE quotes SET state='superseded'
 WHERE model_version_id IN (SELECT id FROM model_versions WHERE model_file_id=$1)
 AND state IN ('draft','pending_operator','offered')`, m.ID)
		if err != nil {
			return 500
		}
	}
	if source != "" {
		err = tx.QueryRow(ctx, `UPDATE model_versions v SET metadata=src.metadata,state=src.state,print_colors=src.print_colors
 FROM model_versions src WHERE src.id=$1 AND v.id=$2 RETURNING v.state`, source, m.VersionID).Scan(&m.State)
		if err != nil {
			return 500
		}
	} else {
		payload, _ := json.Marshal(m.VersionID)
		if _, err = postgres.Enqueue(ctx, tx, postgres.Jobs, "geometry", payload, 3); err != nil {
			return 500
		}
	}
	_, err = tx.Exec(ctx, `UPDATE idempotency_records SET response_snapshot=$4
 WHERE scope=$1 AND actor=$2 AND key=$3`, scope, a.id, key, m)
	if err != nil || tx.Commit(ctx) != nil {
		return 500
	}
	return send(w, 202, m)
}

func lockObject(ctx context.Context, tx pgx.Tx, key string) error {
	_, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", key)
	return err
}

func (s *Service) verify(ctx context.Context, key, version string, size int64, hash string) error {
	obj, err := s.s3.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{VersionID: version})
	if err != nil {
		return err
	}
	defer obj.Close()
	h := sha256.New()
	n, err := io.Copy(h, io.LimitReader(obj, size+1))
	if err != nil {
		return err
	}
	if n != size || hex.EncodeToString(h.Sum(nil)) != hash {
		return errors.New("object integrity mismatch")
	}
	return nil
}
