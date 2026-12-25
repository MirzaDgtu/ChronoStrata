package shop

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/MirzaDgtu/ChronoStrata/internal/postgres"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func Deliver(ctx context.Context, db *pgxpool.Pool) error {
	q := postgres.Queue{Pool: db, Channel: postgres.Outbox}
	var failures error
	for range 50 {
		msg, err := q.Claim(ctx, time.Minute)
		if errors.Is(err, pgx.ErrNoRows) {
			return failures
		}
		if err != nil {
			return err
		}
		if msg.Topic == "web_push" {
			err = deliverPush(ctx, db, msg.Payload, pushClient)
		} else {
			_, err = db.Exec(ctx, `INSERT INTO local_mail(message_id,content)
 VALUES($1,jsonb_build_object('topic',$2::text,'body',$3::jsonb)) ON CONFLICT DO NOTHING`, msg.ID, msg.Topic, msg.Payload)
		}
		if err != nil {
			failures = errors.Join(failures, err)
			if retryErr := q.Retry(ctx, msg, time.Duration(msg.Attempt)*time.Second); retryErr != nil {
				return errors.Join(failures, retryErr)
			}
			continue
		}
		if err = q.Ack(ctx, msg); err != nil {
			return err
		}
	}
	return failures
}

func Sweep(ctx context.Context, db *pgxpool.Pool) error {
	for _, stmt := range []string{
		"UPDATE reservations SET state='expired' WHERE state='active' AND expires_at<=now()",
		"UPDATE quotes SET state='expired' WHERE state='offered' AND expires_at<=now()",
		`UPDATE model_versions v SET state='rejected',metadata='{"warnings":["worker_exhausted"]}'
 WHERE state IN ('uploaded','processing') AND EXISTS(
 SELECT FROM messages m WHERE m.channel='jobs' AND m.topic='geometry' AND m.state='dead' AND m.payload=to_jsonb(v.id))`,
	} {
		if _, err := db.Exec(ctx, stmt); err != nil {
			return err
		}
	}
	return nil
}

func Run(ctx context.Context, db *pgxpool.Pool, log *slog.Logger) {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			work, cancel := context.WithTimeout(ctx, 15*time.Second)
			if err := Sweep(work, db); err != nil && ctx.Err() == nil {
				log.Warn("reservation sweep failed")
			}
			if err := Deliver(work, db); err != nil && ctx.Err() == nil {
				log.Warn("notification delivery failed")
			}
			cancel()
		}
	}
}
