-- V69: persisted scheduled-job status for the Q4 jobs dashboard.
-- One row per job id; written by JobRunRecorder around scheduled ticks.
CREATE TABLE IF NOT EXISTS job_status (
    job_id varchar(64) PRIMARY KEY,
    last_started_at timestamptz,
    last_finished_at timestamptz,
    last_duration_ms bigint,
    last_result varchar(16),
    consecutive_failures int NOT NULL DEFAULT 0,
    last_error varchar(200),
    paused boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now()
);
