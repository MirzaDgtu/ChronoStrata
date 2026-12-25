-- +goose Up
CREATE TABLE saved_prints (
    owner_id uuid NOT NULL REFERENCES customer_accounts(principal_id) ON DELETE CASCADE,
    slot text NOT NULL,
    settings jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, slot)
);
-- +goose Down
DROP TABLE saved_prints;
