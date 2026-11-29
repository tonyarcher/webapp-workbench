function startOfToday(): Date {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date;
}

/** Owns the local-day boundary and its single rollover timer. */
export class TodayClock {
    today = startOfToday();
    private timer: number | null = null;
    private running = false;
    private readonly rollover: () => void;

    constructor(rollover: () => void) {
        this.rollover = rollover;
    }

    start(): void {
        this.stop();
        this.running = true;
        const now = new Date();
        const next = new Date(now);
        next.setHours(24, 0, 1, 0);
        this.timer = window.setTimeout(() => {
            this.timer = null;
            if (!this.running) return;
            const today = startOfToday();
            if (today.getTime() !== this.today.getTime()) {
                this.today = today;
                this.rollover();
            }
            if (this.running) this.start();
        }, next.getTime() - now.getTime());
    }

    stop(): void {
        this.running = false;
        if (this.timer !== null) window.clearTimeout(this.timer);
        this.timer = null;
    }
}
