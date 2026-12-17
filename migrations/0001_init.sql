CREATE TABLE sources (
    id        SERIAL PRIMARY KEY,
    name      TEXT NOT NULL UNIQUE,
    base_url  TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE metrics (
    id   SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    unit TEXT NOT NULL
);

CREATE TABLE measurements (
    id          BIGSERIAL PRIMARY KEY,
    source_id   INT NOT NULL REFERENCES sources(id),
    metric_id   INT NOT NULL REFERENCES metrics(id),
    value       DOUBLE PRECISION NOT NULL,
    measured_at TIMESTAMPTZ NOT NULL,
    UNIQUE (source_id, metric_id, measured_at)
);

CREATE TABLE thresholds (
    id            SERIAL PRIMARY KEY,
    source_id     INT NOT NULL REFERENCES sources(id),
    metric_id     INT NOT NULL REFERENCES metrics(id),
    min_value     DOUBLE PRECISION,
    max_value     DOUBLE PRECISION,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    last_alert_at TIMESTAMPTZ
);