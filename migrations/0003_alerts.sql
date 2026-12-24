DELETE FROM thresholds;  -- nothing is stored there yet

ALTER TABLE thresholds
    ADD COLUMN email TEXT NOT NULL,
    ADD COLUMN unsubscribe_token TEXT NOT NULL UNIQUE DEFAULT (
        replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
    );

CREATE INDEX thresholds_email_idx ON thresholds(email);
