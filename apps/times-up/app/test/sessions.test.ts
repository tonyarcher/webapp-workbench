import './test-setup';
import { expect } from '@esm-bundle/chai';
import {
    deleteSession,
    loadSessions,
    saveSession,
    stalenessLabel,
    touchSession,
    type ResearchSession,
} from '../src/services/sessions';

function session(id: string, name: string, touched: number, saved = touched): ResearchSession {
    return {
        id,
        name,
        route: 'search?q=batteries',
        viewKind: 'search',
        scope: 'all',
        boardId: null,
        articleId: null,
        scrollTop: 120,
        savedAt: saved,
        lastTouchedAt: touched,
    };
}

describe('research sessions storage', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('round-trips sessions most-recently-touched first', () => {
        saveSession(session('1', 'Newer', 2000));
        saveSession(session('2', 'Older', 1000));
        expect(loadSessions().map((s) => s.name)).to.deep.equal(['Newer', 'Older']);
    });

    it('touch moves a session to the top with the new stamp', () => {
        saveSession(session('1', 'Newer', 2000));
        saveSession(session('2', 'Older', 1000));
        touchSession('2', 3000);
        const loaded = loadSessions();
        expect(loaded[0]?.name).to.equal('Older');
        expect(loaded[0]?.lastTouchedAt).to.equal(3000);
    });

    it('delete removes only the target session', () => {
        saveSession(session('1', 'One', 2000));
        saveSession(session('2', 'Two', 1000));
        deleteSession('1');
        expect(loadSessions().map((s) => s.id)).to.deep.equal(['2']);
    });

    it('upsert by id replaces instead of duplicating', () => {
        saveSession(session('1', 'First name', 1000));
        saveSession(session('1', 'Renamed', 2000));
        const loaded = loadSessions();
        expect(loaded.length).to.equal(1);
        expect(loaded[0]?.name).to.equal('Renamed');
    });

    it('corrupt storage loads as empty', () => {
        localStorage.setItem('times-up:research-sessions', '{not json');
        expect(loadSessions()).to.deep.equal([]);
    });
});

describe('stalenessLabel', () => {
    const saved = Date.parse('2026-12-01T12:00:00Z');
    it('uses the weekday within a week', () => {
        const now = saved + 2 * 86_400_000;
        expect(stalenessLabel(saved, 12, now)).to.equal('12 new rows since Tuesday');
        expect(stalenessLabel(saved, 1, now)).to.equal('1 new row since Tuesday');
        expect(stalenessLabel(saved, 0, now)).to.equal('No new rows since Tuesday');
    });

    it('uses month/day for older saves and caps huge counts', () => {
        const now = saved + 30 * 86_400_000;
        expect(stalenessLabel(saved, 20_000, now)).to.equal('10,000+ new rows since Dec 1');
    });

    it('reports unknown when the count failed to load', () => {
        expect(stalenessLabel(saved, null, saved)).to.equal('New rows unknown');
    });
});
