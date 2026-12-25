package access

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/minio/minio-go/v7"
)

// RunCleanup stops with the server. The initial sweep also handles restarts.
func (s *Service) RunCleanup(ctx context.Context, report func()) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		sweep, cancel := context.WithTimeout(ctx, 5*time.Minute)
		err := s.Cleanup(sweep, time.Now().Add(-s.orphanTTL))
		cancel()
		if err != nil && ctx.Err() == nil {
			report()
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *Service) Cleanup(ctx context.Context, before time.Time) error {
	for _, query := range []string{
		"DELETE FROM account_challenges WHERE expires_at<=now()",
		"DELETE FROM login_intents WHERE expires_at<=now()",
		"DELETE FROM access_links WHERE expires_at<=now()",
		"DELETE FROM access_sessions WHERE expires_at<=now()",
		"DELETE FROM request_limits WHERE until_at<=now()",
		"DELETE FROM idempotency_records WHERE request_hash='credential' AND created_at<now()-interval '1 day'",
	} {
		if _, err := s.db.Exec(ctx, query); err != nil {
			return err
		}
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var prefix string
	if err := s.db.QueryRow(ctx, "SELECT prefix FROM storage_namespace").Scan(&prefix); err != nil {
		return err
	}
	opts := minio.ListObjectsOptions{Prefix: prefix, Recursive: true, WithVersions: true}
	for obj := range s.s3.ListObjects(ctx, s.bucket, opts) {
		if obj.Err != nil {
			return obj.Err
		}
		if obj.IsDeleteMarker || !obj.LastModified.Before(before) {
			continue
		}
		// Never issue an unversioned DELETE against a mutable key.
		if obj.VersionID == "" {
			obj.VersionID = "null"
		}
		err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
			if err := lockObject(ctx, tx, obj.Key); err != nil {
				return err
			}
			var pinned bool
			err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM model_versions WHERE storage_key=$1
 AND (storage_version=$2 OR storage_version IS NULL))`, obj.Key, obj.VersionID).Scan(&pinned)
			if err != nil || pinned {
				return err
			}
			return s.s3.RemoveObject(ctx, s.bucket, obj.Key, minio.RemoveObjectOptions{VersionID: obj.VersionID})
		})
		if err != nil {
			return err
		}
	}
	return ctx.Err()
}
