import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    refreshArticleNote,
    type ArticleNoteActionHost,
} from '../../src/web-components/article-view/content/article-view-notes';
import type { Article } from '../../src/packages/core/types';

const NEXT_NOTE_UPDATED_AT = 500;
const NOTE_UPDATED_AT = 42;
const TOKEN_TTL_SECONDS = 3600;
const MS_PER_SECOND = 1000;

function fakeHost(overrides: Partial<ArticleNoteActionHost> = {}): ArticleNoteActionHost & { paints: number } {
    const host = {
        article: { id: 'a1' } as Article,
        articleNoteBody: '',
        articleNoteSavedBody: '',
        articleNoteStatus: '',
        articleNoteUpdatedAt: 0,
        articleNoteConflict: null,
        articleNoteConflictUpdatedAt: 0,
        isConnected: true,
        paints: 0,
        paint() {
            this.paints++;
        },
        onArticleNoteInput: () => {},
        onSaveArticleNote: () => {},
        onUseServerNote: () => {},
        onKeepMineNote: () => {},
        ...overrides,
    };
    return host as ArticleNoteActionHost & { paints: number };
}

describe('article note load race', () => {
    const realFetch = window.fetch;

    beforeEach(() => {
        const b64url = (value: string) => btoa(value).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
        const exp = Math.floor(Date.now() / MS_PER_SECOND) + TOKEN_TTL_SECONDS;
        const token = [b64url('{"alg":"RS256"}'), b64url(JSON.stringify({ sub: 'u1', exp })), 'sig'].join('.');
        localStorage.setItem('times-up.auth.tokens', JSON.stringify({ access: token, refresh: 'r', exp }));
    });

    afterEach(() => {
        window.fetch = realFetch;
        localStorage.clear();
    });

    function deferredNoteFetch(): { resolve: () => void } {
        let resolveFetch: (() => void) | null = null;
        let resolved = false;
        const respond = () =>
            new Response(JSON.stringify({ articleId: 'a1', body: 'server text', updatedAt: 42 }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        window.fetch = (() =>
            new Promise<Response>((resolve) => {
                if (resolved) resolve(respond());
                else resolveFetch = () => resolve(respond());
            })) as typeof fetch;
        return {
            resolve: () => {
                resolved = true;
                resolveFetch?.();
            },
        };
    }

    it('applies the server note when the editor is clean', async () => {
        const deferred = deferredNoteFetch();
        const host = fakeHost();
        const pending = refreshArticleNote(host);
        deferred.resolve();
        await pending;
        expect(host.articleNoteBody).to.equal('server text');
        expect(host.articleNoteUpdatedAt).to.equal(NOTE_UPDATED_AT);
        expect(host.paints).to.equal(1);
    });

    it('does not clobber typed text when a slow load resolves', async () => {
        const deferred = deferredNoteFetch();
        const host = fakeHost({ articleNoteBody: 'draft' });
        const pending = refreshArticleNote(host);
        deferred.resolve();
        await pending;
        expect(host.articleNoteBody).to.equal('draft');
        expect(host.paints).to.equal(0);
    });

    it('does not clear an active conflict when a slow load resolves', async () => {
        const deferred = deferredNoteFetch();
        const host = fakeHost({ articleNoteBody: 'mine', articleNoteConflict: 'server newer' });
        const pending = refreshArticleNote(host);
        deferred.resolve();
        await pending;
        expect(host.articleNoteBody).to.equal('mine');
        expect(host.articleNoteConflict).to.equal('server newer');
        expect(host.paints).to.equal(0);
    });

    it('does not let a stale initial load overwrite a just-saved note', async () => {
        const deferred = deferredNoteFetch();
        const host = fakeHost({
            articleNoteBody: 'hello',
            articleNoteSavedBody: 'hello',
            articleNoteUpdatedAt: 500,
        });
        const pending = refreshArticleNote(host);
        deferred.resolve();
        await pending;
        expect(host.articleNoteBody).to.equal('hello');
        expect(host.articleNoteUpdatedAt).to.equal(NEXT_NOTE_UPDATED_AT);
        expect(host.paints).to.equal(0);
    });
});
