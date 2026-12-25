-- +goose Up
-- Preserve the guest owner and its existing model, quote and order permissions.
CREATE TABLE customer_accounts (
    principal_id uuid PRIMARY KEY REFERENCES principals(id),
    email text NOT NULL UNIQUE,
    password_hash bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE customer_accounts;
