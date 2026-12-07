import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { PollingNotifier } from '../../src/services/polling-notifier';

const INTERVAL_MS = 20;
const WAIT_MS = 70;

class FakeNotifier extends PollingNotifier {
    runs = 0;
    hold: Promise<void> | null = null;

    protected readonly intervalMs = INTERVAL_MS;

    protected check(): Promise<unknown> {
        this.runs += 1;
        return this.hold ?? Promise.resolve();
    }
}

function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function setHidden(hidden: boolean): void {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
}

describe('PollingNotifier', () => {
    it('checks immediately and then on the interval', async () => {
        const notifier = new FakeNotifier();
        notifier.start();
        expect(notifier.runs).to.equal(1);
        await wait(WAIT_MS);
        expect(notifier.runs).to.be.greaterThan(1);
        notifier.stop();
    });

    it('skips a tick while a check is still running', async () => {
        const notifier = new FakeNotifier();
        let release: () => void = () => {};
        notifier.hold = new Promise<void>((resolve) => {
            release = resolve;
        });
        notifier.start();
        await wait(WAIT_MS);
        expect(notifier.runs).to.equal(1);
        release();
        notifier.hold = null;
        await wait(WAIT_MS);
        expect(notifier.runs).to.be.greaterThan(1);
        notifier.stop();
    });

    it('checks when the tab is hidden and stops listening after stop', async () => {
        const notifier = new FakeNotifier();
        setHidden(true);
        notifier.start();
        expect(notifier.runs).to.equal(1);
        await wait(0);
        document.dispatchEvent(new Event('visibilitychange'));
        expect(notifier.runs).to.equal(2);
        notifier.stop();
        document.dispatchEvent(new Event('visibilitychange'));
        expect(notifier.runs).to.equal(2);
    });

    it('starts only one interval', async () => {
        const notifier = new FakeNotifier();
        notifier.start();
        notifier.start();
        await wait(WAIT_MS);
        const afterDoubleStart = notifier.runs;
        notifier.stop();
        const single = new FakeNotifier();
        single.start();
        await wait(WAIT_MS);
        single.stop();
        expect(afterDoubleStart).to.equal(single.runs);
    });
});
