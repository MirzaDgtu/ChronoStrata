-- +goose Up
ALTER TABLE customer_accounts ADD COLUMN delivery jsonb;

-- +goose Down
ALTER TABLE customer_accounts DROP COLUMN delivery;
