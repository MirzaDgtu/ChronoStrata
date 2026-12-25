-- +goose Up
ALTER TABLE model_versions ADD COLUMN print_colors jsonb;
-- +goose Down
ALTER TABLE model_versions DROP COLUMN print_colors;
