-- +goose Up
CREATE TABLE messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    channel text NOT NULL CHECK (channel IN ('jobs', 'outbox')),
    topic text NOT NULL CHECK (btrim(topic) <> ''),
    payload jsonb NOT NULL,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'leased', 'done', 'dead')),
    max_attempts integer NOT NULL CHECK (max_attempts > 0),
    attempt integer NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND max_attempts),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Next pickup time, or the lease deadline while a worker owns the message.
    available_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX messages_available ON messages (channel, available_at, id)
    WHERE state IN ('pending', 'leased');

-- +goose Down
DROP TABLE messages;
