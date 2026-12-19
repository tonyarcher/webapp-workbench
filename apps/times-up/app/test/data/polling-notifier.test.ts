import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { PollingNotifier } from '../../src/services/polling-notifier';

class FakeNotifier extends PollingNotifier {
    runs = 0;
    protected readonly intervalMs = 60_000;

    protected check(): Promise<unknown> {
        this.runs += 1;
        return Promise.resolve();
    }
}

describe('PollingNotifier', () => {
    it('checks once on start and ignores duplicate start while running', () => {
        const notifier = new FakeNotifier();
        notifier.start();
        notifier.start();
        expect(notifier.runs).to.equal(1);
        notifier.stop();
    });
});
