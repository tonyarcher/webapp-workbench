/**
 * One background poller: an interval, one in-flight check at a time, and an
 * immediate check when the tab is hidden (the moment a result found while
 * reading is worth announcing). Subclasses supply the interval and the check.
 */
export abstract class PollingNotifier {
    /** Milliseconds between checks. */
    protected abstract readonly intervalMs: number;

    /** One check. Rejections are the caller's business; the next tick retries. */
    protected abstract check(): Promise<unknown>;

    private started = false;
    private timer: number | null = null;
    private checking = false;

    start(): void {
        if (this.started || typeof window === 'undefined') return;
        this.started = true;
        this.timer = window.setInterval(() => this.run(), this.intervalMs);
        document.addEventListener('visibilitychange', this.onVisibilityChange);
        this.run();
    }

    stop(): void {
        if (!this.started) return;
        this.started = false;
        if (this.timer !== null) {
            window.clearInterval(this.timer);
            this.timer = null;
        }
        document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }

    /** Skip a tick while one check is still running; never queue a second. */
    private run(): void {
        if (this.checking) return;
        this.checking = true;
        void this.check().finally(() => {
            this.checking = false;
        });
    }

    private onVisibilityChange = (): void => {
        if (typeof document !== 'undefined' && document.hidden) this.run();
    };
}
