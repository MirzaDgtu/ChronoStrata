package postgres

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
)

//go:embed migrations/*.sql
var migrations embed.FS

func Open(ctx context.Context) (*pgxpool.Pool, error) {
	url := os.Getenv("LOGISTICS_DATABASE_URL")
	if url == "" {
		return nil, errors.New("missing logistics database url")
	}
	return pgxpool.New(ctx, url)
}
func Migrate(ctx context.Context, db *pgxpool.Pool) error {
	entries, err := migrations.ReadDir("migrations")
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "select pg_advisory_xact_lock(902301)"); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "create table if not exists logistics_migrations(name text primary key, applied_at timestamptz not null default now())"); err != nil {
			return err
		}
		for _, entry := range entries {
			tag, err := tx.Exec(ctx, "insert into logistics_migrations(name) values($1) on conflict do nothing", entry.Name())
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				continue
			}
			data, err := migrations.ReadFile("migrations/" + entry.Name())
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, string(data)); err != nil {
				return fmt.Errorf("migration %s: %w", entry.Name(), err)
			}
		}
		return nil
	})
}
