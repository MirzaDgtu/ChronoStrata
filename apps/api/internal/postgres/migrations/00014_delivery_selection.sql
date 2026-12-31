-- +goose Up
ALTER TABLE quotes
 ADD COLUMN delivery_mode text NOT NULL DEFAULT 'legacy' CHECK(delivery_mode IN ('legacy','logistics_v1')),
 ADD COLUMN option_id text;
CREATE TABLE delivery_choices (
 option_id text PRIMARY KEY,
 quote_id uuid NOT NULL REFERENCES quotes(id),
 input bytea NOT NULL,
 snapshot bytea NOT NULL
);
ALTER TABLE quotes ADD FOREIGN KEY(option_id) REFERENCES delivery_choices(option_id);
ALTER TABLE orders ADD COLUMN delivery_snapshot bytea;
