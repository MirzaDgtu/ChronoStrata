package access

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/MirzaDgtu/ChronoStrata/internal/shop"
	"github.com/SherClockHolmes/webpush-go"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type notice struct {
	ID      string     `json:"id"`
	Topic   string     `json:"topic"`
	Target  string     `json:"targetId"`
	Created time.Time  `json:"createdAt"`
	Ship    *time.Time `json:"shipAt,omitempty"`
	Read    bool       `json:"read"`
}

func (s *Service) notifications(w http.ResponseWriter, r *http.Request, a actor) int {
	ctx := r.Context()
	var settings map[string]shop.Channels
	var device *string
	err := s.db.QueryRow(ctx, `SELECT notification_settings,(SELECT id::text FROM push_devices WHERE session_hash=$2)
 FROM customer_accounts WHERE principal_id=$1`, a.id, a.hash).Scan(&settings, &device)
	if err == pgx.ErrNoRows {
		return 403
	}
	if err != nil {
		return 500
	}
	if strings.HasSuffix(r.URL.Path, "/push") {
		return s.pushDevice(w, r, a)
	}
	var id int64
	if raw := chi.URLParam(r, "id"); raw != "" {
		id, err = strconv.ParseInt(raw, 10, 64)
		if err != nil || id <= 0 {
			return 400
		}
	}
	if r.Method == http.MethodGet {
		if settings == nil {
			settings = shop.DefaultSettings()
		}
		rows, err := s.db.Query(ctx, `SELECT id::text,topic,target_id,created_at,ship_at,read_at IS NOT NULL
 FROM notification_events WHERE owner_id=$1 AND channels->>'app'='true' AND ($2::bigint=0 OR id<$2)
 ORDER BY notification_events.id DESC LIMIT 21`, a.id, id)
		if err != nil {
			return 500
		}
		items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[notice])
		if err != nil {
			return 500
		}
		result := map[string]any{"settings": settings, "items": items[:min(len(items), 20)], "connected": device != nil, "publicKey": shop.PushPublicKey()}
		if device != nil {
			result["deviceId"] = *device
		}
		if len(items) > 20 {
			result["next"] = items[19].ID
		}
		return send(w, 200, result)
	}
	if id != 0 {
		tag, err := s.db.Exec(ctx, `UPDATE notification_events SET read_at=coalesce(read_at,now())
 WHERE owner_id=$1 AND id=$2 AND channels->>'app'='true'`, a.id, id)
		if err != nil {
			return 500
		}
		if tag.RowsAffected() == 0 {
			return 404
		}
	} else {
		var prefs map[string]map[string]*bool
		if !decode(r, &prefs) || len(prefs) != len(shop.NotificationTopics) {
			return 400
		}
		for _, topic := range shop.NotificationTopics {
			c := prefs[topic]
			if len(c) != 3 || c["email"] == nil || c["app"] == nil || c["push"] == nil {
				return 400
			}
		}
		if _, err = s.db.Exec(ctx, "UPDATE customer_accounts SET notification_settings=$2 WHERE principal_id=$1", a.id, prefs); err != nil {
			return 500
		}
	}
	w.WriteHeader(204)
	return 0
}

func (s *Service) pushDevice(w http.ResponseWriter, r *http.Request, a actor) int {
	ctx := r.Context()
	if r.Method == http.MethodDelete {
		if _, err := s.db.Exec(ctx, "DELETE FROM push_devices WHERE session_hash=$1", a.hash); err != nil {
			return 500
		}
	} else {
		var sub struct {
			Transport string       `json:"transport"`
			Endpoint  string       `json:"endpoint"`
			Keys      webpush.Keys `json:"keys"`
		}
		if !decode(r, &sub) || sub.Transport != "web" || !shop.ValidSubscription(sub.Endpoint, sub.Keys) {
			return 400
		}
		if shop.PushPublicKey() == "" {
			return 503
		}
		tx, err := s.db.Begin(ctx)
		if err != nil {
			return 500
		}
		defer tx.Rollback(ctx)
		// A browser endpoint moves with the current session. Rotate the device ID
		// on reassignment so old queued jobs cannot follow it to another account.
		if _, err = tx.Exec(ctx, "DELETE FROM push_devices WHERE session_hash=$1 AND endpoint<>$2", a.hash, sub.Endpoint); err != nil {
			return 500
		}
		_, err = tx.Exec(ctx, `INSERT INTO push_devices(session_hash,transport,endpoint,keys) VALUES($1,'web',$2,$3)
 ON CONFLICT(endpoint) DO UPDATE SET session_hash=excluded.session_hash,keys=excluded.keys,
 id=CASE WHEN push_devices.session_hash=excluded.session_hash THEN push_devices.id ELSE gen_random_uuid() END`, a.hash, sub.Endpoint, sub.Keys)
		if err != nil || tx.Commit(ctx) != nil {
			return 500
		}
	}
	w.WriteHeader(204)
	return 0
}
