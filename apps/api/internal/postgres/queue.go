package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Channel string

const (
	Jobs   Channel = "jobs"
	Outbox Channel = "outbox"
)

type Queue struct {
	Pool    *pgxpool.Pool
	Channel Channel
}

type Message struct {
	ID      string
	Topic   string
	Payload json.RawMessage
	Attempt int
}

var ErrLeaseLost = errors.New("message lease expired or already released")

type queryRower interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

// Enqueue accepts a pgx.Tx so the outbox event commits with its business change.
func Enqueue(ctx context.Context, db queryRower, channel Channel, topic string, payload json.RawMessage, maxAttempts int) (string, error) {
	var id string
	err := db.QueryRow(ctx, `
 INSERT INTO messages(channel,topic,payload,max_attempts)
 VALUES ($1,$2,$3,$4) RETURNING id`, channel, topic, payload, maxAttempts).Scan(&id)
	return id, err
}

// Claim returns pgx.ErrNoRows when no work is ready. An expired lease counts
// as an attempt even if the worker crashed before reporting its result.
func (q Queue) Claim(ctx context.Context, lease time.Duration) (Message, error) {
	var m Message
	if lease < time.Microsecond {
		return m, errors.New("lease must be at least one microsecond")
	}
	err := q.Pool.QueryRow(ctx, `
 WITH exhausted AS (
    SELECT id FROM messages
    WHERE channel=$1 AND state='leased' AND available_at<=statement_timestamp()
      AND attempt=max_attempts
    ORDER BY available_at,id LIMIT 100 FOR UPDATE SKIP LOCKED
 ), reap AS (
    UPDATE messages SET state='dead' FROM exhausted WHERE messages.id=exhausted.id
 ), candidate AS (
    SELECT id FROM messages
    WHERE channel=$1 AND state IN ('pending','leased')
      AND available_at<=statement_timestamp() AND attempt<max_attempts
    ORDER BY available_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
 )
 UPDATE messages m SET state='leased',attempt=attempt+1,
    available_at=clock_timestamp()+$2::bigint * interval '1 microsecond'
 FROM candidate WHERE m.id=candidate.id
 RETURNING m.id,m.topic,m.payload,m.attempt`, q.Channel, lease.Microseconds()).Scan(&m.ID, &m.Topic, &m.Payload, &m.Attempt)
	return m, err
}

func (q Queue) Ack(ctx context.Context, m Message) error {
	return q.release(ctx, m, true, 0)
}

func (q Queue) Retry(ctx context.Context, m Message, delay time.Duration) error {
	if delay < 0 {
		return errors.New("negative retry delay")
	}
	return q.release(ctx, m, false, delay)
}

func (q Queue) release(ctx context.Context, m Message, done bool, delay time.Duration) error {
	tag, err := q.Pool.Exec(ctx, `
 UPDATE messages SET
    state=CASE WHEN $4 THEN 'done' WHEN attempt>=max_attempts THEN 'dead' ELSE 'pending' END,
    available_at=clock_timestamp()+$5::bigint * interval '1 microsecond'
 WHERE channel=$1 AND id=$2 AND attempt=$3 AND state='leased' AND available_at>clock_timestamp()`,
		q.Channel, m.ID, m.Attempt, done, delay.Microseconds())
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrLeaseLost
	}
	return nil
}
