import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    currentAccountId,
    currentUsername,
    hasSession,
    listSavedAccounts,
    removeSavedAccount,
    switchAccount,
} from '../../src/services/auth';

const MS_PER_SECOND = 1000;

function jwt(payload: Record<string, unknown>): string {
    const body = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    return `x.${body}.y`;
}

function token(sub: string, username: string, expOffset = 3600) {
    return {
        access: jwt({ sub, preferred_username: username, exp: Math.floor(Date.now() / MS_PER_SECOND) + expOffset }),
        refresh: `refresh-${sub}`,
        exp: Math.floor(Date.now() / MS_PER_SECOND) + expOffset,
    };
}

describe('auth accounts', () => {
    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
    });

    afterEach(() => {
        localStorage.clear();
        sessionStorage.clear();
    });

    it('migrates a legacy single token into accounts', () => {
        localStorage.setItem('times-up.auth.tokens', JSON.stringify(token('sub-1', 'alice')));
        expect(hasSession()).to.equal(true);
        expect(currentUsername()).to.equal('alice');
        expect(currentAccountId()).to.equal('sub-1');
        expect(listSavedAccounts().map((a) => a.username)).to.deep.equal(['alice']);
    });

    it('switches between saved accounts without losing sessions', () => {
        localStorage.setItem(
            'times-up.auth.accounts',
            JSON.stringify([
                { id: 'sub-1', username: 'alice', tokens: token('sub-1', 'alice') },
                { id: 'sub-2', username: 'bob', tokens: token('sub-2', 'bob') },
            ]),
        );
        localStorage.setItem('times-up.auth.active', 'sub-1');
        expect(currentUsername()).to.equal('alice');
        switchAccount('sub-2');
        expect(currentUsername()).to.equal('bob');
        expect(currentAccountId()).to.equal('sub-2');
        expect(listSavedAccounts()).to.have.length(2);
    });

    it('removing active account falls back to another saved account', () => {
        localStorage.setItem(
            'times-up.auth.accounts',
            JSON.stringify([
                { id: 'sub-1', username: 'alice', tokens: token('sub-1', 'alice') },
                { id: 'sub-2', username: 'bob', tokens: token('sub-2', 'bob') },
            ]),
        );
        localStorage.setItem('times-up.auth.active', 'sub-1');
        const next = removeSavedAccount('sub-1');
        expect(next?.username).to.equal('bob');
        expect(currentUsername()).to.equal('bob');
        expect(listSavedAccounts()).to.have.length(1);
    });
});
