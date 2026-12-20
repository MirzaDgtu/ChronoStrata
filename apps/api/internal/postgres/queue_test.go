package postgres

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
)

func queuePool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool, err := NewPool(t.Context(), testDatabaseURL(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	db := stdlib.OpenDBFromPool(pool)
	defer db.Close()
	if err := Migrate(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	return pool
}

func TestQueueRecovery(t *testing.T) {
	ctx := t.Context()
	pool := queuePool(t)
	q := Queue{Pool: pool, Channel: Jobs}
	id, err := Enqueue(ctx, pool, Jobs, "slice", []byte(`{"model":1}`), 2)
	if err != nil {
		t.Fatal(err)
	}
	claim := func() Message {
		m, err := q.Claim(ctx, time.Minute)
		if err != nil || m.ID != id || m.Topic != "slice" || len(m.Payload) == 0 {
			t.Fatalf("claim %+v: %v", m, err)
		}
		return m
	}
	first := claim()
	if _, err := q.Claim(ctx, time.Minute); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("duplicate claim: %v", err)
	}
	expire := func() {
		if _, err := pool.Exec(ctx, "UPDATE messages SET available_at=now()-interval '1 second' WHERE id=$1", id); err != nil {
			t.Fatal(err)
		}
	}
	expire()
	second := claim()
	if second.Attempt != 2 {
		t.Fatal(second)
	}
	if err := q.Ack(ctx, first); !errors.Is(err, ErrLeaseLost) {
		t.Fatalf("stale ack: %v", err)
	}
	expire()
	if _, err := q.Claim(ctx, time.Minute); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("exhausted: %v", err)
	}
	var state string
	if err := pool.QueryRow(ctx, "SELECT state FROM messages WHERE id=$1", id).Scan(&state); err != nil || state != "dead" {
		t.Fatalf("%s: %v", state, err)
	}
}

func TestQueueWorkerExit(t *testing.T) {
	const workerURL = "CHRONOSTRATA_TEST_WORKER_URL"
	if url := os.Getenv(workerURL); url != "" {
		pool, err := NewPool(t.Context(), url)
		if err != nil {
			t.Fatal(err)
		}
		q := Queue{Pool: pool, Channel: Jobs}
		m, err := q.Claim(t.Context(), 200*time.Millisecond)
		if err != nil || m.Attempt != 1 {
			t.Fatalf("worker claim %+v: %v", m, err)
		}
		return // Exit without acknowledging the job.
	}
	pool := queuePool(t)
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	id, err := Enqueue(ctx, pool, Jobs, "slice", []byte("{}"), 2)
	if err != nil {
		t.Fatal(err)
	}
	child := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestQueueWorkerExit$")
	child.Env = append(os.Environ(), workerURL+"="+pool.Config().ConnString())
	if output, err := child.CombinedOutput(); err != nil {
		t.Fatalf("worker exited: %v %s", err, output)
	}
	q := Queue{Pool: pool, Channel: Jobs}
	for {
		m, err := q.Claim(ctx, time.Minute)
		if errors.Is(err, pgx.ErrNoRows) {
			time.Sleep(25 * time.Millisecond)
			continue
		}
		if err != nil || m.ID != id || m.Attempt != 2 {
			t.Fatalf("recovered %+v: %v", m, err)
		}
		if err := q.Ack(ctx, m); err != nil {
			t.Fatal(err)
		}
		break
	}
}

func TestTransactionalOutbox(t *testing.T) {
	ctx := t.Context()
	pool := queuePool(t)
	q := Queue{Pool: pool, Channel: Outbox}
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := Enqueue(ctx, tx, Outbox, "paid", []byte("{}"), 3); err != nil {
		t.Fatal(err)
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	empty := func(channel Channel) {
		if _, err := (Queue{Pool: pool, Channel: channel}).Claim(ctx, time.Minute); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("channel %s: %v", channel, err)
		}
	}
	empty(Outbox)
	id, err := Enqueue(ctx, pool, Outbox, "paid", []byte("{}"), 2)
	if err != nil {
		t.Fatal(err)
	}
	empty(Jobs)
	m, err := q.Claim(ctx, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if err := q.Retry(ctx, m, 0); err != nil {
		t.Fatal(err)
	}
	m, err = q.Claim(ctx, time.Minute)
	if err != nil || m.ID != id || m.Attempt != 2 {
		t.Fatalf("retry %+v: %v", m, err)
	}
	if err := q.Ack(ctx, m); err != nil {
		t.Fatal(err)
	}
	empty(Outbox)
}
