CREATE TABLE delivery_options (
 id text PRIMARY KEY,
 origin_id text NOT NULL REFERENCES origins,
 production_quote_id text NOT NULL,
 revision bigint NOT NULL CHECK (revision>0),
 input bytea NOT NULL,
 snapshot bytea NOT NULL,
 valid_until timestamptz NOT NULL
);
