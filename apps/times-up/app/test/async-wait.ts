const TEST_DEADLINE_MS = 300_000;
const MAX_POLL_INTERVAL_MS = 20;

/**
 * Polls `done` until it returns true or the deadline passes.
 * The first yield is 0 ms and the interval doubles up to 20 ms, so
 * promise-driven work settles in a few turns without delaying timers.
 */
export async function waitForCondition(done: () => boolean, deadlineMs = TEST_DEADLINE_MS): Promise<boolean> {
    const deadline = Date.now() + deadlineMs;
    let intervalMs = 0;
    while (Date.now() < deadline) {
        if (done()) return true;
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
        intervalMs = intervalMs === 0 ? 1 : Math.min(intervalMs * 2, MAX_POLL_INTERVAL_MS);
    }
    return done();
}
