package logisticsbus

import (
	"context"
	"crypto/rand"
	"fmt"
	v1 "github.com/MirzaDgtu/ChronoStrata/packages/logistics-proto/gen/logistics/v1"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"testing"
)

func TestReplayAfterCommit(t *testing.T) { exercise(t, []int64{1, 1}, 1) }
func TestRevisionGap(t *testing.T)       { exercise(t, []int64{1, 3, 2, 3}, 3) }
func exercise(t *testing.T, revisions []int64, want int) {
	url := os.Getenv("TEST_LOGISTICS_DATABASE_URL")
	if url == "" {
		t.Skip("requires integration")
	}
	db, err := pgxpool.New(t.Context(), url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := t.Context()
	id := rand.Text()
	if _, err := db.Exec(ctx, "create table if not exists test_effects(id text,kind text,revision bigint)"); err != nil {
		t.Fatal(err)
	}
	apply := func(ctx context.Context, tx pgx.Tx, e *v1.Event) error {
		_, err := tx.Exec(ctx, "insert into test_effects values ($1,'effect',$2),($1,'notification',$2)", e.AggregateId, e.Revision)
		return err
	}
	for _, r := range revisions {
		e := &v1.Event{EventId: fmt.Sprint(id, r), OrderId: id, AggregateId: id, Revision: r, SchemaVersion: 1, Payload: &v1.Event_ShipmentReady{ShipmentReady: &v1.ShipmentStatus{ShipmentId: id}}}
		// Re-deliver after database commit with no broker acknowledgement.
		if err := Receive(ctx, db, e, apply); err != nil {
			t.Fatal(err)
		}
	}
	var effects, notifications, rev int
	err = db.QueryRow(ctx, "select count(*) filter(where kind='effect'),count(*) filter(where kind='notification'),max(revision) from test_effects where id=$1", id).Scan(&effects, &notifications, &rev)
	if err != nil || effects != want || notifications != want || rev != want {
		t.Fatalf("effects=%d notifications=%d revision=%d: %v", effects, notifications, rev, err)
	}
}
