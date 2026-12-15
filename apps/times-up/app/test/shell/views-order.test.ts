import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { switchAccount } from '../../src/services/auth';
import { DEFAULT_VIEWS_ORDER, loadViewsOrder, moveViewKey, saveViewsOrder } from '../../src/services/views-order';

const MS_PER_SECOND = 1000;
const TOKEN_TTL_SECONDS = 3600;

function jwt(payload: Record<string, unknown>): string {
    const body = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    return `x.${body}.y`;
}

function token(sub: string, username: string) {
    return {
        access: jwt({
            sub,
            preferred_username: username,
            exp: Math.floor(Date.now() / MS_PER_SECOND) + TOKEN_TTL_SECONDS,
        }),
        refresh: `refresh-${sub}`,
        exp: Math.floor(Date.now() / MS_PER_SECOND) + TOKEN_TTL_SECONDS,
    };
}

function seedTwoAccounts(): void {
    localStorage.setItem(
        'times-up.auth.accounts',
        JSON.stringify([
            { id: 'sub-1', username: 'alice', tokens: token('sub-1', 'alice') },
            { id: 'sub-2', username: 'bob', tokens: token('sub-2', 'bob') },
        ]),
    );
    localStorage.setItem('times-up.auth.active', 'sub-1');
}

describe('moveViewKey', () => {
    it('crosses the Interesting block into the top group', () => {
        const next = moveViewKey(DEFAULT_VIEWS_ORDER, 'frontpage', 'all', 'before');
        const expectedLead = ['frontpage', 'all', 'today'];
        expect(next.slice(0, expectedLead.length)).to.deep.equal(expectedLead);
    });

    it('lands second when dropped between the pinned rows', () => {
        const next = moveViewKey(DEFAULT_VIEWS_ORDER, 'frontpage', 'all', 'after');
        const expectedLead = ['all', 'frontpage', 'today'];
        expect(next.slice(0, expectedLead.length)).to.deep.equal(expectedLead);
    });

    it('still reorders within a group', () => {
        const next = moveViewKey(DEFAULT_VIEWS_ORDER, 'brief', 'alerts', 'before');
        expect(next.indexOf('brief')).to.equal(next.indexOf('alerts') - 1);
    });

    it('appends with no target and ignores an unknown drag', () => {
        expect(moveViewKey(DEFAULT_VIEWS_ORDER, 'ask', null).at(-1)).to.equal('ask');
        expect(moveViewKey(DEFAULT_VIEWS_ORDER, 'nope', 'all')).to.deep.equal(DEFAULT_VIEWS_ORDER);
    });
});

describe('views order account isolation (#217)', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    afterEach(() => {
        localStorage.clear();
    });

    it('keeps each account on its own saved order', () => {
        seedTwoAccounts();
        const custom = moveViewKey(DEFAULT_VIEWS_ORDER, 'ask', 'all', 'before');
        saveViewsOrder(custom);
        expect(loadViewsOrder()).to.deep.equal(custom);

        switchAccount('sub-2');
        expect(loadViewsOrder()).to.deep.equal(DEFAULT_VIEWS_ORDER);

        switchAccount('sub-1');
        expect(loadViewsOrder()).to.deep.equal(custom);
    });

    it('migrates a legacy unscoped order to the first account only', () => {
        seedTwoAccounts();
        const legacy = moveViewKey(DEFAULT_VIEWS_ORDER, 'ask', 'all', 'before');
        localStorage.setItem('times-up:views-order', JSON.stringify(legacy));
        expect(loadViewsOrder()).to.deep.equal(legacy);
        expect(localStorage.getItem('times-up:views-order')).to.equal(null);

        switchAccount('sub-2');
        expect(loadViewsOrder()).to.deep.equal(DEFAULT_VIEWS_ORDER);
    });

    it('a save before any read drops the legacy unscoped order', () => {
        seedTwoAccounts();
        const legacy = moveViewKey(DEFAULT_VIEWS_ORDER, 'ask', 'all', 'before');
        localStorage.setItem('times-up:views-order', JSON.stringify(legacy));
        const custom = moveViewKey(DEFAULT_VIEWS_ORDER, 'brief', 'all', 'before');
        saveViewsOrder(custom);
        expect(localStorage.getItem('times-up:views-order')).to.equal(null);
        expect(loadViewsOrder()).to.deep.equal(custom);

        switchAccount('sub-2');
        expect(loadViewsOrder()).to.deep.equal(DEFAULT_VIEWS_ORDER);
    });
});
