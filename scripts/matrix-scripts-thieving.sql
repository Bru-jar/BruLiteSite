BEGIN;
ALTER TABLE matrix_scripts.listings
    DROP CONSTRAINT listings_id_check,
    ADD CONSTRAINT listings_id_check CHECK (id IN ('mining', 'motherlode-mine', 'woodcutting', 'thieving') OR id ~ '^quest-(0|[1-9][0-9]{0,8})$');
INSERT INTO matrix_scripts.listings (id) VALUES ('thieving') ON CONFLICT DO NOTHING;
COMMIT;
