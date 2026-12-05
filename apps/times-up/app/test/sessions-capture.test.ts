import './test-setup';
import { expect } from '@esm-bundle/chai';
import { restoreScrollWhenReady } from '../src/web-components/app-shell/sessions-capture';

function fakeContainer(resetReads: number) {
    let value = 0;
    let reads = 0;
    let sets = 0;
    const container = {
        scrollHeight: 5000,
        get scrollTop(): number {
            reads++;
            return reads <= resetReads ? 0 : value;
        },
        set scrollTop(next: number) {
            sets++;
            value = next;
        },
    } as unknown as HTMLElement;
    return { container, stats: () => ({ reads, sets, value }) };
}

describe('restoreScrollWhenReady', () => {
    it('stops forcing scroll once the target position sticks', async () => {
        const { container, stats } = fakeContainer(0);
        await restoreScrollWhenReady(120, 10, () => container);
        expect(stats().sets).to.equal(1);
        expect(stats().value).to.equal(120);
    });

    it('re-applies while renders keep resetting the position', async () => {
        const { container, stats } = fakeContainer(2);
        await restoreScrollWhenReady(120, 10, () => container);
        expect(stats().sets).to.be.greaterThan(1);
        expect(stats().value).to.equal(120);
    });

    it('gives up after the attempt budget when nothing renders', async () => {
        let calls = 0;
        await restoreScrollWhenReady(120, 3, () => {
            calls++;
            return null;
        });
        expect(calls).to.equal(3);
    });
});
