import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { buildAskRequest, syncedScopeId } from '../../src/services/ask';

const ONE_DAY_MS = 86_400_000;
const TO_DAY = 3;
const TO_YEAR = 2026;
const FROM_YEAR = 2026;

describe('ask request builder', () => {
    it('builds an everything request without scope', () => {
        const build = buildAskRequest('  grid storage this week  ', 'all', '', '', '');
        expect(build).to.deep.equal({ request: { question: 'grid storage this week', limit: 8 } });
    });

    it('builds folder, feed, and board scopes', () => {
        expect(buildAskRequest('q', 'folder', 'f1', '', '')).to.deep.equal({
            request: { question: 'q', scope: 'folder:f1', limit: 8 },
        });
        expect(buildAskRequest('q', 'feed', 'feed-1', '', '')).to.deep.equal({
            request: { question: 'q', scope: 'feed:feed-1', limit: 8 },
        });
        expect(buildAskRequest('q', 'board', 'b1', '', '')).to.deep.equal({
            request: { question: 'q', scope: 'board:b1', limit: 8 },
        });
    });

    it('requires a scope id and a question', () => {
        expect(buildAskRequest('q', 'board', '', '', '')).to.deep.equal({ error: 'Choose a board to search.' });
        expect(buildAskRequest('   ', 'all', '', '', '')).to.deep.equal({ error: 'Ask a question first.' });
    });

    it('maps dates to an inclusive UTC range', () => {
        const build = buildAskRequest('q', 'all', '', '2026-01-02', '2026-01-03');
        expect(build).to.deep.equal({
            request: {
                question: 'q',
                fromMs: Date.UTC(FROM_YEAR, 0, 2),
                toMs: Date.UTC(TO_YEAR, 0, TO_DAY) + ONE_DAY_MS - 1,
                limit: 8,
            },
        });
    });

    it('syncs the scope selection to the first option by default', () => {
        expect(syncedScopeId('board', '', ['b1', 'b2'])).to.equal('b1');
        expect(syncedScopeId('board', 'b2', ['b1', 'b2'])).to.equal('b2');
        expect(syncedScopeId('board', 'gone', ['b1'])).to.equal('b1');
        expect(syncedScopeId('board', 'b1', [])).to.equal('b1');
        expect(syncedScopeId('all', 'b1', ['b1'])).to.equal('');
    });

    it('rejects inverted ranges', () => {
        expect(buildAskRequest('q', 'all', '', '2026-01-03', '2026-01-02')).to.deep.equal({
            error: 'From date is after the To date.',
        });
    });
});
