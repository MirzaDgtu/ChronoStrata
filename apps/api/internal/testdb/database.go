package testdb

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

func URL(t *testing.T) string {
	t.Helper()
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx := context.Background()
	root, err := sql.Open("pgx", databaseURL)
	if err != nil {
		t.Fatalf("open root database: %v", err)
	}
	schema := fmt.Sprintf("foundation_test_%d_%d", os.Getpid(), time.Now().UnixNano())
	if _, err := root.ExecContext(ctx, `CREATE SCHEMA `+schema); err != nil {
		root.Close()
		t.Fatalf("create test schema: %v", err)
	}

	parsed, err := url.Parse(databaseURL)
	if err != nil {
		root.Close()
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	query := parsed.Query()
	query.Set("search_path", schema)
	parsed.RawQuery = query.Encode()
	t.Cleanup(func() {
		defer root.Close()
		if _, err := root.ExecContext(context.Background(), `DROP SCHEMA `+schema+` CASCADE`); err != nil {
			t.Errorf("drop test schema: %v", err)
		}
	})
	return parsed.String()
}
