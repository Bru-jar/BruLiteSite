BEGIN;
ALTER TABLE matrix_scripts.listings
    DROP CONSTRAINT listings_id_check,
    ADD CONSTRAINT listings_id_check CHECK (id IN ('mining', 'motherlode-mine', 'woodcutting', 'thieving', 'wintertodt', 'account-builder') OR id ~ '^quest-(0|[1-9][0-9]{0,8})$');
INSERT INTO matrix_scripts.listings (id) VALUES ('account-builder') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS matrix_scripts.candidate_grants (
    account_id text NOT NULL,
    script_id text NOT NULL CHECK (script_id IN ('account-builder', 'woodcutting', 'mining')),
    version text NOT NULL,
    expires_at timestamptz,
    PRIMARY KEY (account_id, script_id),
    FOREIGN KEY (script_id, version) REFERENCES matrix_scripts.releases (script_id, version)
);
COMMIT;
