package shop

import (
	"context"
	"crypto/ecdh"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/SherClockHolmes/webpush-go"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func PushPublicKey() string {
	raw, err := base64.RawURLEncoding.DecodeString(os.Getenv("VAPID_PRIVATE_KEY"))
	if err != nil || os.Getenv("VAPID_SUBJECT") == "" {
		return ""
	}
	key, err := ecdh.P256().NewPrivateKey(raw)
	if err != nil {
		return ""
	}
	return base64.RawURLEncoding.EncodeToString(key.PublicKey().Bytes())
}

func ValidSubscription(endpoint string, keys webpush.Keys) bool {
	u, err := url.Parse(endpoint)
	if err != nil || len(endpoint) > 2048 || u.Scheme != "https" || u.User != nil || u.Fragment != "" || len(u.Path) < 2 {
		return false
	}
	// Never send server-side requests to arbitrary user-provided destinations.
	switch u.Host {
	case "fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", "wns2-par02p.notify.windows.com":
	default:
		return false
	}
	auth, err := base64.RawURLEncoding.DecodeString(keys.Auth)
	if err != nil || len(auth) != 16 {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(keys.P256dh)
	if err != nil {
		return false
	}
	_, err = ecdh.P256().NewPublicKey(raw)
	return err == nil
}

var pushClient = &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func deliverPush(ctx context.Context, db *pgxpool.Pool, payload []byte, client webpush.HTTPClient) error {
	var job struct{ Event, Device string }
	if err := json.Unmarshal(payload, &job); err != nil {
		return err
	}
	var sub webpush.Subscription
	var target, topic string
	err := db.QueryRow(ctx, `SELECT d.endpoint,d.keys,e.target_id,e.topic FROM push_devices d
 JOIN access_sessions s ON s.token_hash=d.session_hash
 JOIN notification_events e ON e.owner_id=s.principal_id
 WHERE d.id=$1 AND e.id=$2::text::bigint AND s.expires_at>now() AND d.transport='web'`, job.Device, job.Event).Scan(&sub.Endpoint, &sub.Keys, &target, &topic)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	public := PushPublicKey()
	if public == "" || !ValidSubscription(sub.Endpoint, sub.Keys) {
		return errors.New("push unavailable")
	}
	body, err := json.Marshal(object{"device": job.Device, "event": job.Event, "topic": topic, "targetId": target})
	if err != nil {
		return err
	}
	resp, err := webpush.SendNotificationWithContext(ctx, body, &sub, &webpush.Options{
		HTTPClient: client, TTL: 3600, Topic: job.Event, Subscriber: os.Getenv("VAPID_SUBJECT"),
		VAPIDPublicKey: public, VAPIDPrivateKey: os.Getenv("VAPID_PRIVATE_KEY"),
	})
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 404 || resp.StatusCode == 410 {
		_, err = db.Exec(ctx, "DELETE FROM push_devices WHERE id=$1", job.Device)
		return err
	}
	if resp.StatusCode/100 != 2 {
		return errors.New("push provider rejected message")
	}
	return nil
}
