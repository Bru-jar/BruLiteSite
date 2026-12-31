ALTER TABLE matrix_scripts.listings ADD COLUMN IF NOT EXISTS artwork_digest text
    CHECK (artwork_digest IS NULL OR (artwork_digest ~ '^[0-9a-f]{64}$' AND id NOT LIKE 'quest-%'));
