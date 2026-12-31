CREATE TABLE logistics_outbox (
 event_id text PRIMARY KEY,
 order_id text NOT NULL,
 payload bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 published_at timestamptz
);
CREATE INDEX logistics_unsent ON logistics_outbox(created_at) WHERE published_at IS NULL;

CREATE TABLE logistics_inbox (
 event_id text PRIMARY KEY,
 aggregate_id text NOT NULL,
 revision bigint NOT NULL,
 payload bytea NOT NULL,
 received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 applied_at timestamptz,
 reason text
);
CREATE UNIQUE INDEX logistics_revision ON logistics_inbox(aggregate_id,revision) WHERE reason IS NULL;
CREATE INDEX logistics_pending ON logistics_inbox(received_at) WHERE applied_at IS NULL;
ALTER TABLE event_lag RENAME TO consumer_lag;
CREATE VIEW event_lag AS
 SELECT * FROM consumer_lag
 UNION ALL SELECT 'outbox',created_at FROM logistics_outbox WHERE published_at IS NULL
 UNION ALL SELECT 'inbox',received_at FROM logistics_inbox WHERE applied_at IS NULL;
