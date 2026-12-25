-- +goose Up
ALTER TABLE customer_accounts ADD COLUMN verified_at timestamptz;
ALTER TABLE access_sessions
 ADD COLUMN public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 ADD COLUMN started_at timestamptz,
 ADD COLUMN device text NOT NULL DEFAULT '';
CREATE INDEX sessions_owner ON access_sessions(principal_id);

-- A challenge is also its own transactional mail queue entry.
CREATE TABLE account_challenges (
 owner_id uuid NOT NULL REFERENCES customer_accounts(principal_id) ON DELETE CASCADE,
 purpose text NOT NULL CHECK (purpose IN ('verify','change','reset')),
 session_hash text REFERENCES access_sessions(token_hash) ON DELETE CASCADE,
 nonce uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 proof_hash text NOT NULL,
 local_proof text,
 attempts int NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 next_delivery timestamptz DEFAULT now(),
 PRIMARY KEY (owner_id,purpose)
);
CREATE UNIQUE INDEX recovery_token ON account_challenges(proof_hash) WHERE purpose='reset';
CREATE INDEX challenge_delivery ON account_challenges(next_delivery) WHERE next_delivery IS NOT NULL;
CREATE TABLE customer_identities (
 provider text NOT NULL,
 subject text NOT NULL,
 owner_id uuid NOT NULL REFERENCES customer_accounts(principal_id) ON DELETE CASCADE,
 PRIMARY KEY (provider,subject), UNIQUE(owner_id,provider)
);
CREATE TABLE login_intents (
 state_hash text PRIMARY KEY, provider text NOT NULL, browser_hash text NOT NULL,
 session_hash text REFERENCES access_sessions(token_hash) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
);
-- +goose Down
DROP TABLE login_intents,customer_identities,account_challenges;
DROP INDEX sessions_owner;
ALTER TABLE access_sessions DROP COLUMN device,DROP COLUMN started_at,DROP COLUMN public_id;
ALTER TABLE customer_accounts DROP COLUMN verified_at;
