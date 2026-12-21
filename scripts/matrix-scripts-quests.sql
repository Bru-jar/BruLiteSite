BEGIN;
ALTER TABLE matrix_scripts.listings
    DROP CONSTRAINT listings_id_check,
    ADD CONSTRAINT listings_id_check CHECK (id IN ('mining', 'motherlode-mine', 'woodcutting') OR id ~ '^quest-(0|[1-9][0-9]{0,8})$'),
    ADD COLUMN IF NOT EXISTS development_version text;
ALTER TABLE matrix_scripts.grants ADD COLUMN IF NOT EXISTS tester boolean NOT NULL DEFAULT false;
COMMIT;
