-- +goose Up
CREATE TABLE storage_namespace (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    prefix text NOT NULL DEFAULT ('uploads/' || gen_random_uuid()::text || '/')
);
INSERT INTO storage_namespace DEFAULT VALUES;
CREATE TABLE principals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    role text NOT NULL CHECK (role IN ('guest','operator','administrator')),
    email text UNIQUE,
    creation_key text UNIQUE,
    password_hash bytea,
    CHECK ((role='guest' AND email IS NULL AND password_hash IS NULL)
        OR (role<>'guest' AND email IS NOT NULL AND password_hash IS NOT NULL))
);
CREATE TABLE access_sessions (
    token_hash text PRIMARY KEY,
    principal_id uuid NOT NULL REFERENCES principals(id),
    expires_at timestamptz NOT NULL
);
CREATE INDEX session_expiry ON access_sessions(expires_at);
CREATE TABLE access_links (
    token_hash text PRIMARY KEY,
    principal_id uuid NOT NULL REFERENCES principals(id),
    expires_at timestamptz NOT NULL
);
CREATE INDEX link_owner ON access_links(principal_id);
CREATE TABLE request_limits (
    client text PRIMARY KEY,
    until_at timestamptz NOT NULL,
    hits integer NOT NULL
);
ALTER TABLE model_files ADD COLUMN owner_id uuid REFERENCES principals(id);
ALTER TABLE model_versions ADD COLUMN storage_version text;
CREATE UNIQUE INDEX pinned_objects ON model_versions(storage_key,storage_version);
-- +goose StatementBegin
CREATE FUNCTION protect_file() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.storage_version IS NOT NULL AND
       (OLD.storage_key,OLD.storage_version,OLD.sha256,OLD.size_bytes,OLD.model_file_id,OLD.version)
       IS DISTINCT FROM
       (NEW.storage_key,NEW.storage_version,NEW.sha256,NEW.size_bytes,NEW.model_file_id,NEW.version)
    THEN RAISE EXCEPTION 'immutable model file'; END IF;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER protect_file BEFORE UPDATE ON model_versions
    FOR EACH ROW EXECUTE FUNCTION protect_file();

-- +goose Down
DROP TRIGGER protect_file ON model_versions;
DROP FUNCTION protect_file();
ALTER TABLE model_versions DROP COLUMN storage_version;
ALTER TABLE model_files DROP COLUMN owner_id;
DROP TABLE request_limits, access_links, access_sessions, principals, storage_namespace;
