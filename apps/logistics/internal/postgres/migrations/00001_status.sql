CREATE TABLE event_lag (
 stream text PRIMARY KEY,
 pending_since timestamptz NOT NULL
);
