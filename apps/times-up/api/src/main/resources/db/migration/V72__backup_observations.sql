-- V72: operator-attested backup observations + restore-drill runs (Q6).
CREATE TABLE IF NOT EXISTS backup_observations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    duration_minutes int NOT NULL,
    age_minutes int NOT NULL,
    recorded_by uuid NOT NULL
);
CREATE TABLE IF NOT EXISTS drill_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ran_at timestamptz NOT NULL DEFAULT now(),
    result varchar(16) NOT NULL,
    detail varchar(200),
    ran_by uuid NOT NULL
);
