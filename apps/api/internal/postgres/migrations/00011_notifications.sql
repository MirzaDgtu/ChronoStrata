-- +goose Up
ALTER TABLE customer_accounts ADD COLUMN notification_settings jsonb;

CREATE TABLE notification_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES principals(id),
    topic text NOT NULL,
    target_id uuid NOT NULL,
    ship_at timestamptz,
    channels jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz
);
CREATE INDEX notification_inbox ON notification_events(owner_id, id DESC)
    WHERE channels->>'app' = 'true';

CREATE TABLE push_devices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_hash text NOT NULL UNIQUE REFERENCES access_sessions(token_hash) ON DELETE CASCADE,
    transport text NOT NULL,
    endpoint text NOT NULL UNIQUE,
    keys jsonb NOT NULL
);

-- +goose Down
DROP TABLE push_devices, notification_events;
ALTER TABLE customer_accounts DROP COLUMN notification_settings;
