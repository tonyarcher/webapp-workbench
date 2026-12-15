import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { runAlertCheck } from '../../src/services/alerts/alert-notifications';
import { runClusterAlertCheck } from '../../src/services/alerts/cluster-alerts';
import { loadQuietHours, saveQuietHours } from '../../src/services/alerts/quiet-hours';
import {
    currentAccountId,
    currentUsername,
    hasSession,
    listSavedAccounts,
    removeSavedAccount,
    switchAccount,
} from '../../src/services/auth';
import { loadBriefingSchedule, saveBriefingSchedule } from '../../src/services/brief/briefing-schedule';
import {
    loadInterestingStrictnessMap,
    saveInterestingStrictnessMap,
} from '../../src/services/interests/interesting-settings';

const MS_PER_SECOND = 1000;
const MINUTES_PER_HOUR = 60;
const QUIET_START_HOUR = 22;
const QUIET_END_HOUR = 7;
const LATE_HOUR = 23;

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

    it('keeps interesting strictness synced cache per account', () => {
        localStorage.setItem(
            'times-up.auth.accounts',
            JSON.stringify([
                { id: 'sub-1', username: 'alice', tokens: token('sub-1', 'alice') },
                { id: 'sub-2', username: 'bob', tokens: token('sub-2', 'bob') },
            ]),
        );
        localStorage.setItem('times-up.auth.active', 'sub-1');
        saveInterestingStrictnessMap({ 'folder-1': 80 });
        expect(loadInterestingStrictnessMap()).to.deep.equal({ 'folder-1': 80 });

        switchAccount('sub-2');
        expect(loadInterestingStrictnessMap()).to.deep.equal({});

        switchAccount('sub-1');
        expect(loadInterestingStrictnessMap()).to.deep.equal({ 'folder-1': 80 });
    });

    it('keeps quiet hours and briefing schedule per account', () => {
        localStorage.setItem(
            'times-up.auth.accounts',
            JSON.stringify([
                { id: 'sub-1', username: 'alice', tokens: token('sub-1', 'alice') },
                { id: 'sub-2', username: 'bob', tokens: token('sub-2', 'bob') },
            ]),
        );
        localStorage.setItem('times-up.auth.active', 'sub-1');
        saveQuietHours({ enabled: true, startMinute: 1200, endMinute: 420 });
        saveBriefingSchedule({ enabled: true, morningMinute: 360, eveningMinute: 1080, zone: 'UTC' });
        expect(loadQuietHours().enabled).to.equal(true);
        expect(loadBriefingSchedule().enabled).to.equal(true);

        switchAccount('sub-2');
        expect(loadQuietHours().enabled).to.equal(false);
        expect(loadBriefingSchedule().enabled).to.equal(false);

        switchAccount('sub-1');
        expect(loadQuietHours().enabled).to.equal(true);
        expect(loadBriefingSchedule().enabled).to.equal(true);
    });

    it('alert gates read the signed-in account quiet hours', async () => {
        localStorage.setItem(
            'times-up.auth.accounts',
            JSON.stringify([{ id: 'sub-1', username: 'alice', tokens: token('sub-1', 'alice') }]),
        );
        localStorage.setItem('times-up.auth.active', 'sub-1');
        saveQuietHours({
            enabled: true,
            startMinute: QUIET_START_HOUR * MINUTES_PER_HOUR,
            endMinute: QUIET_END_HOUR * MINUTES_PER_HOUR,
        });
        const lateEvening = new Date();
        lateEvening.setHours(LATE_HOUR, 0, 0, 0);
        const alertResult = await runAlertCheck({
            fetchGroups: async () => [],
            show: async () => true,
            permission: 'granted',
            hidden: true,
            now: lateEvening,
        });
        expect(alertResult).to.equal('quiet');
        const clusterResult = await runClusterAlertCheck({
            permission: 'granted',
            hidden: true,
            now: lateEvening,
        });
        expect(clusterResult).to.equal('quiet');
    });
});
