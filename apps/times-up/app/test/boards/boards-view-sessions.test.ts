import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    buildSessionsSection,
    type SessionsPanelHost,
} from '../../src/web-components/boards-view/boards-view-sessions';
import type { ResearchSession } from '../../src/services/storage/sessions';

const SESSION_ROW_COUNT = 12;

const session: ResearchSession = {
    id: 's1',
    name: 'Battery investigation',
    route: 'search?q=batteries',
    viewKind: 'search',
    scope: 'all',
    boardId: null,
    articleId: null,
    scrollTop: 120,
    savedAt: Date.parse('2026-12-01T12:00:00Z'),
    lastTouchedAt: Date.parse('2026-12-02T12:00:00Z'),
};

describe('boards sessions panel', () => {
    function stubHost(
        overrides: Partial<SessionsPanelHost> = {},
    ): SessionsPanelHost & { resumed: ResearchSession[]; deleted: ResearchSession[] } {
        const resumed: ResearchSession[] = [];
        const deleted: ResearchSession[] = [];
        return {
            sessions: [session],
            newRowCounts: new Map([['s1', SESSION_ROW_COUNT]]),
            onResumeSession: (s) => resumed.push(s),
            onDeleteSession: (s) => deleted.push(s),
            resumed,
            deleted,
            ...overrides,
        };
    }

    it('renders the session name with staleness meta', () => {
        const section = buildSessionsSection(stubHost());
        expect(section.querySelector('.session-open')?.textContent).to.equal('Battery investigation');
        expect(section.querySelector('.session-meta')?.textContent).to.contain('12 new rows since');
    });

    it('resumes and deletes through the host callbacks', () => {
        const host = stubHost();
        const section = buildSessionsSection(host);
        (section.querySelector('.session-open') as HTMLButtonElement).click();
        (section.querySelector('.session-row .btn.danger') as HTMLButtonElement).click();
        expect(host.resumed.map((s) => s.id)).to.deep.equal(['s1']);
        expect(host.deleted.map((s) => s.id)).to.deep.equal(['s1']);
    });

    it('shows guidance with no sessions', () => {
        const section = buildSessionsSection(stubHost({ sessions: [] }));
        expect(section.querySelector('.sessions-empty')).to.not.equal(null);
    });
});
