import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { clearClientDb, closeDb, getDb, setActiveAccount } from '../../src/db/db-base';

describe('client database clearing', () => {
    beforeEach(() => {
        setActiveAccount('test-user');
    });
    afterEach(() => {
        setActiveAccount(null);
    });
    it('opens the active account database after a clear', async () => {
        const original = globalThis.BroadcastChannel;
        class QuietChannel {
            onmessage: ((event: MessageEvent) => void) | null = null;
            postMessage(): void {}
        }
        Object.defineProperty(globalThis, 'BroadcastChannel', { value: QuietChannel, configurable: true });
        try {
            const clearing = clearClientDb();
            const opening = getDb();
            await clearing;
            const db = await opening;
            expect(db.name).to.equal('times-up:test-user');
            await closeDb();
        } finally {
            Object.defineProperty(globalThis, 'BroadcastChannel', { value: original, configurable: true });
            await closeDb();
        }
    });
});
