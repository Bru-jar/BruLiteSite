BEGIN;

ALTER TABLE matrix_scripts.listings
    DROP CONSTRAINT listings_id_check,
    ADD CONSTRAINT listings_id_check CHECK (id IN ('mining', 'motherlode-mine', 'woodcutting'));

INSERT INTO matrix_scripts.listings (id) VALUES ('motherlode-mine') ON CONFLICT DO NOTHING;

COMMIT;
