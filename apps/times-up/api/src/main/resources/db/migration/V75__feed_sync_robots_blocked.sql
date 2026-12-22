-- V75: a robots.txt denial is a policy block, not a transient failure.
-- Set when the robots gate denies a fetch and cleared on a successful fetch.
-- Blocked feeds recheck weekly via next_attempt_at instead of the 24h backoff cap.
ALTER TABLE feed_sync ADD COLUMN IF NOT EXISTS blocked_by_robots_at timestamptz;
