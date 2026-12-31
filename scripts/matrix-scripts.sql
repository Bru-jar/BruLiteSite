CREATE SCHEMA IF NOT EXISTS matrix_scripts;

CREATE TABLE IF NOT EXISTS matrix_scripts.listings (
    id text PRIMARY KEY CONSTRAINT listings_id_check CHECK (id IN ('mining', 'motherlode-mine', 'woodcutting', 'thieving', 'wintertodt', 'account-builder') OR id ~ '^quest-(0|[1-9][0-9]{0,8})$'),
    published_version text,
    development_version text,
    artwork_digest text CHECK (artwork_digest IS NULL OR (artwork_digest ~ '^[0-9a-f]{64}$' AND id NOT LIKE 'quest-%'))
);
INSERT INTO matrix_scripts.listings (id) VALUES ('mining'), ('motherlode-mine'), ('woodcutting'), ('thieving'), ('wintertodt'), ('account-builder') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS matrix_scripts.releases (
    script_id text NOT NULL REFERENCES matrix_scripts.listings (id),
    version text NOT NULL,
    digest text NOT NULL,
    manifest_digest text NOT NULL,
    manifest text NOT NULL,
    signature text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (script_id, version)
);

CREATE TABLE IF NOT EXISTS matrix_scripts.candidate_grants (
    account_id text NOT NULL,
    script_id text NOT NULL CHECK (script_id IN ('account-builder', 'woodcutting', 'mining')),
    version text NOT NULL,
    expires_at timestamptz,
    PRIMARY KEY (account_id, script_id),
    FOREIGN KEY (script_id, version) REFERENCES matrix_scripts.releases (script_id, version)
);

CREATE TABLE IF NOT EXISTS matrix_scripts.grants (
    account_id text NOT NULL,
    script_id text NOT NULL REFERENCES matrix_scripts.listings (id),
    expires_at timestamptz,
    tester boolean NOT NULL DEFAULT false,
    PRIMARY KEY (account_id, script_id)
);

CREATE TABLE IF NOT EXISTS matrix_scripts.audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor text NOT NULL,
    action text NOT NULL,
    script_id text NOT NULL,
    detail text NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now()
);
