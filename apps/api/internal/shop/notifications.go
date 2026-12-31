package shop

import (
	"encoding/json"

	"github.com/MirzaDgtu/ChronoStrata/internal/postgres"
)

var NotificationTopics = [...]string{"offer", "paid", "printing", "ready", "tracking", "delay"}

type Channels struct {
	App   bool `json:"app"`
	Email bool `json:"email"`
	Push  bool `json:"push"`
}

func DefaultSettings() map[string]Channels {
	settings := make(map[string]Channels)
	for _, topic := range NotificationTopics {
		settings[topic] = Channels{App: true, Email: true}
	}
	return settings
}

func notify(r *request, topic, email string, data object) error {
	target := data["orderId"]
	if topic == "offer" {
		target = data["quoteId"]
	}
	var owner string
	var settings map[string]Channels
	err := r.row(`SELECT f.owner_id,a.notification_settings FROM quotes q
 JOIN model_versions v ON v.id=q.model_version_id JOIN model_files f ON f.id=v.model_file_id
 LEFT JOIN customer_accounts a ON a.principal_id=f.owner_id
 WHERE q.id=CASE WHEN $1::boolean THEN $2::uuid ELSE (SELECT quote_id FROM orders WHERE id=$2) END`, topic == "offer", target).Scan(&owner, &settings)
	if err != nil {
		return err
	}
	if settings == nil {
		settings = DefaultSettings()
	}
	channels := settings[topic]
	if topic == "delivered" {
		channels = settings["ready"]
	}
	var event string
	if err = r.row(`INSERT INTO notification_events(owner_id,topic,target_id,ship_at,channels)
 VALUES($1,$2,$3,$4,$5) RETURNING id::text`, owner, topic, target, data["shipAt"], channels).Scan(&event); err != nil {
		return err
	}
	if channels.Push {
		var devices []string
		if err = r.row(`SELECT ARRAY(SELECT d.id::text FROM push_devices d JOIN access_sessions s ON s.token_hash=d.session_hash
 WHERE s.principal_id=$1 AND s.expires_at>now())`, owner).Scan(&devices); err != nil {
			return err
		}
		for _, device := range devices {
			if err = enqueueNotice(r, "web_push", object{"event": event, "device": device}); err != nil {
				return err
			}
		}
	}
	if !channels.Email {
		return nil
	}
	if id, ok := target.(string); ok && topic != "offer" {
		data["path"] = "/orders/" + id
	}
	data["email"] = email
	data["event"] = event
	return enqueueNotice(r, topic, data)
}

func enqueueNotice(r *request, topic string, data object) error {
	payload, err := json.Marshal(data)
	if err != nil {
		return err
	}
	_, err = postgres.Enqueue(r.ctx, r.tx, postgres.Outbox, topic, payload, 5)
	return err
}
