package access

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"os"
	"time"

	"github.com/MirzaDgtu/ChronoStrata/internal/geometry"
	"github.com/MirzaDgtu/ChronoStrata/internal/postgres"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/minio/minio-go/v7"
	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/imports/wasi_snapshot_preview1"
	"github.com/tetratelabs/wazero/sys"
)

type sandbox struct {
	runtime  wazero.Runtime
	compiled wazero.CompiledModule
}

func openSandbox(ctx context.Context, path string) (sandbox, error) {
	code, err := os.ReadFile(path)
	if err != nil {
		return sandbox{}, err
	}
	rt := wazero.NewRuntimeWithConfig(ctx, wazero.NewRuntimeConfig().WithMemoryLimitPages(4096).WithCloseOnContextDone(true))
	if _, err = wasi_snapshot_preview1.Instantiate(ctx, rt); err != nil {
		rt.Close(ctx)
		return sandbox{}, err
	}
	compiled, err := rt.CompileModule(ctx, code)
	if err != nil {
		rt.Close(ctx)
		return sandbox{}, err
	}
	return sandbox{rt, compiled}, nil
}

// The module receives only stdin/stdout, no preopened directories, sockets,
// environment or host process arguments. Each instance owns its linear memory.
func (box sandbox) inspect(ctx context.Context, data []byte) (geometry.Model, error) {
	timeout := 10 * time.Second
	// Large 3MF assemblies stream hundreds of MiB through the WASI decoder.
	if bytes.HasPrefix(data, []byte("PK")) {
		timeout = time.Minute
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	var output bytes.Buffer
	cfg := wazero.NewModuleConfig().WithName("").WithStdin(bytes.NewReader(data)).WithStdout(&output)
	mod, err := box.runtime.InstantiateModule(ctx, box.compiled, cfg)
	if mod != nil {
		defer mod.Close(ctx)
	}
	var m geometry.Model
	var exit *sys.ExitError
	if errors.As(err, &exit) && exit.ExitCode() == 3 {
		return m, geometry.ErrBinaryFaceLimit
	}
	if err != nil {
		return m, err
	}
	if err = json.Unmarshal(output.Bytes(), &m); err != nil {
		return m, err
	}
	for i := range m.Parts {
		m.Parts[i].ID = uuid.NewString()
	}
	return m, nil
}

func (s *Service) process(ctx context.Context, box sandbox, msg postgres.Message) error {
	var id string
	if msg.Topic != "geometry" || json.Unmarshal(msg.Payload, &id) != nil {
		return errors.New("invalid job")
	}
	var key, version, hash string
	var size int64
	err := s.db.QueryRow(ctx, `UPDATE model_versions SET state='processing'
 WHERE id=$1 AND state IN ('uploaded','processing') RETURNING storage_key,storage_version,sha256,size_bytes`, id).Scan(&key, &version, &hash, &size)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if size < 1 || size > 128<<20 {
		return errors.New("invalid stored size")
	}
	obj, err := s.s3.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{VersionID: version})
	if err != nil {
		return err
	}
	defer obj.Close()
	data, err := io.ReadAll(io.LimitReader(obj, size+1))
	if err != nil {
		return err
	}
	sum := sha256.Sum256(data)
	if int64(len(data)) != size || hex.EncodeToString(sum[:]) != hash {
		return errors.New("storage mismatch")
	}
	m, err := box.inspect(ctx, data)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	state := "awaiting_confirmation"
	if err != nil {
		state = "rejected"
		warning := "invalid_unsupported_or_over_limit"
		if errors.Is(err, geometry.ErrBinaryFaceLimit) {
			warning = "binary_stl_triangle_limit"
		}
		m = geometry.Model{Warnings: []string{warning}}
	}
	_, err = s.db.Exec(ctx, "UPDATE model_versions SET state=$2,metadata=$3 WHERE id=$1 AND state='processing'", id, state, m)
	return err
}

func (s *Service) StartWorker(ctx context.Context, logger *slog.Logger) (func(), error) {
	box, err := openSandbox(ctx, env("GEOMETRY_WASM", "bin/geometry.wasm"))
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		defer box.runtime.Close(context.Background())
		q := postgres.Queue{Pool: s.db, Channel: postgres.Jobs}
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for ctx.Err() == nil {
			msg, err := q.Claim(ctx, 90*time.Second)
			if err != nil {
				if !errors.Is(err, pgx.ErrNoRows) && ctx.Err() == nil {
					logger.Warn("queue unavailable")
				}
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
				}
				continue
			}
			work, stop := context.WithTimeout(ctx, 75*time.Second)
			err = s.process(work, box, msg)
			stop()
			if err != nil {
				logger.Warn("geometry retry", "job", msg.ID, "attempt", msg.Attempt)
				err = q.Retry(ctx, msg, time.Duration(msg.Attempt)*time.Second)
			} else {
				err = q.Ack(ctx, msg)
			}
			if err != nil && ctx.Err() == nil {
				logger.Warn("cannot release job", "job", msg.ID)
			}
		}
	}()
	return func() { cancel(); <-done }, nil
}
