-- Apply after matrix-scripts.sql using the existing marketplace schema owner.
BEGIN;

CREATE TABLE IF NOT EXISTS matrix_scripts.run_statistics (
    account_id text NOT NULL CHECK (account_id ~ '^[0-9]{17,20}$'),
    run_id uuid NOT NULL,
    active_seconds integer NOT NULL CHECK (active_seconds BETWEEN 0 AND 31536000),
    xp bigint NOT NULL CHECK (xp BETWEEN 0 AND 5000000000),
    PRIMARY KEY (account_id, run_id),
    CHECK (active_seconds > 0 OR xp > 0)
);

COMMIT;
