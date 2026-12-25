package shop

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/MirzaDgtu/ChronoStrata/internal/postgres"
	"github.com/MirzaDgtu/ChronoStrata/internal/testdb"
	"github.com/SherClockHolmes/webpush-go"
	"github.com/jackc/pgx/v5/stdlib"
)

type fakeProvider struct {
	status, calls int
	topic         string
}

func (f *fakeProvider) Do(req *http.Request) (*http.Response, error) {
	f.calls++
	f.topic = req.Header.Get("Topic")
	return &http.Response{StatusCode: f.status, Body: http.NoBody}, nil
}

func TestPushDelivery(t *testing.T) {
	ctx := t.Context()
	pool, err := postgres.NewPool(ctx, testdb.URL(t))
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	db := stdlib.OpenDBFromPool(pool)
	defer db.Close()
	if err = postgres.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	private, public, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("VAPID_PRIVATE_KEY", private)
	t.Setenv("VAPID_SUBJECT", "test@example.org")
	keys := webpush.Keys{Auth: "AAAAAAAAAAAAAAAAAAAAAA", P256dh: public}
	if ValidSubscription("https://localhost/example", keys) || ValidSubscription("https://fcm.googleapis.com@localhost/test", keys) {
		t.Fatal("unexpected endpoint accepted")
	}
	var device, event string
	err = pool.QueryRow(ctx, `WITH p AS (INSERT INTO principals(role) VALUES('guest') RETURNING id),
 s AS (INSERT INTO access_sessions SELECT 'session',id,now()+interval '1 hour' FROM p RETURNING token_hash),
 d AS (INSERT INTO push_devices(session_hash,transport,endpoint,keys)
 SELECT token_hash,'web','https://fcm.googleapis.com/test',$1 FROM s RETURNING id),
 e AS (INSERT INTO notification_events(owner_id,topic,target_id,channels)
 SELECT id,'paid',gen_random_uuid(),'{"push":true}' FROM p RETURNING id)
 SELECT d.id,e.id::text FROM d,e`, keys).Scan(&device, &event)
	if err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(object{"device": device, "event": event})
	// An unavailable provider must not block the next mail message.
	t.Setenv("VAPID_SUBJECT", "")
	if _, err = postgres.Enqueue(ctx, pool, postgres.Outbox, "web_push", payload, 5); err != nil {
		t.Fatal(err)
	}
	if _, err = postgres.Enqueue(ctx, pool, postgres.Outbox, "paid", json.RawMessage("{}"), 5); err != nil {
		t.Fatal(err)
	}
	if Deliver(ctx, pool) == nil {
		t.Fatal("expected failed push")
	}
	var n int
	if err = pool.QueryRow(ctx, "SELECT count(*) FROM local_mail").Scan(&n); err != nil || n != 1 {
		t.Fatal("mail blocked by push", err)
	}
	t.Setenv("VAPID_SUBJECT", "test@example.org")
	provider := &fakeProvider{}
	for i, status := range []int{503, 201, 410, 201} {
		provider.status = status
		err = deliverPush(ctx, pool, payload, provider)
		if (err != nil) != (i == 0) || provider.topic != event || provider.calls != min(i+1, 3) {
			t.Fatal(i, err, provider)
		}
	}
}
