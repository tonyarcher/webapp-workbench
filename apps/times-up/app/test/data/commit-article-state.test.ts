import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { commitArticleState } from '../../src/packages/data/mutations-read';
import { articlesApi } from '../../src/services/api';
import { queryClient } from '../../src/packages/data/query';

type StateResponse = { ok: true; updated: number };

function fakeUpdateState(response: StateResponse): () => void {
    const original = articlesApi.updateState;
    articlesApi.updateState = () => Promise.resolve(response);
    return () => {
        articlesApi.updateState = original;
    };
}

describe('article state persistence acknowledgement', () => {
    it('resolves when the API persists every update', async () => {
        const restore = fakeUpdateState({ ok: true, updated: 2 });
        try {
            await commitArticleState([
                { id: 'a1', read: true },
                { id: 'a2', read: true },
            ]);
        } finally {
            restore();
        }
    });

    it('rejects and invalidates cached article lists when the API persists nothing', async () => {
        const restore = fakeUpdateState({ ok: true, updated: 0 });
        const originalInvalidate = queryClient.invalidateQueries;
        let invalidated = false;
        queryClient.invalidateQueries = (() => {
            invalidated = true;
            return Promise.resolve();
        }) as typeof queryClient.invalidateQueries;
        try {
            let rejected = false;
            try {
                await commitArticleState([{ id: 'a1', read: true }]);
            } catch {
                rejected = true;
            }
            expect(rejected).to.equal(true);
            expect(invalidated).to.equal(true);
        } finally {
            queryClient.invalidateQueries = originalInvalidate;
            restore();
        }
    });

    it('rejects a partial acknowledgement so the list refetches truth', async () => {
        const restore = fakeUpdateState({ ok: true, updated: 1 });
        try {
            let rejected = false;
            try {
                await commitArticleState([
                    { id: 'a1', read: true },
                    { id: 'a2', read: true },
                ]);
            } catch {
                rejected = true;
            }
            expect(rejected).to.equal(true);
        } finally {
            restore();
        }
    });
});
