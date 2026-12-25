-- +goose Up
ALTER TABLE model_versions ADD COLUMN file_name text NOT NULL DEFAULT '';

-- +goose Down
ALTER TABLE model_versions DROP COLUMN file_name;
