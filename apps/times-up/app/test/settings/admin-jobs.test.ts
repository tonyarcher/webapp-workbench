import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    AdminJobsSection,
    freshAdminJobsState,
    type AdminJobsUiState,
} from '../../src/web-components/settings/forms/settings-section-admin-jobs';
import type { PanelHost } from '../../src/web-components/settings/sections';

describe('admin jobs section', () => {
    it('renders job rows with state and actions wired to the host', () => {
        const pausedCalls: Array<[string, boolean]> = [];
        const ranJobs: string[] = [];
        const state: AdminJobsUiState = {
            ...freshAdminJobsState(),
            isAdmin: true,
            data: {
                jobs: [
                    {
                        jobId: 'feed-poller',
                        label: 'Feed poller',
                        schedule: 'every minute',
                        state: 'ok',
                        lastFinishedAt: 1_700_000_000_000,
                        lastDurationMs: 42,
                        lastError: null,
                        consecutiveFailures: 0,
                        paused: false,
                        runNowAvailable: false,
                    },
                    {
                        jobId: 'topic-sensors',
                        label: 'Topic sensors',
                        schedule: 'hourly',
                        state: 'never-run',
                        lastFinishedAt: null,
                        lastDurationMs: null,
                        lastError: null,
                        consecutiveFailures: 0,
                        paused: false,
                        runNowAvailable: true,
                    },
                ],
            },
        };
        const host = {
            jobs: state,
            loadAdminJobs: () => undefined,
            setJobPaused: (jobId: string, paused: boolean) => {
                pausedCalls.push([jobId, paused]);
            },
            runJobNow: (jobId: string) => {
                ranJobs.push(jobId);
            },
        } as unknown as PanelHost;
        const section = new AdminJobsSection();
        expect(section.isVisible(host)).to.equal(true);
        const root = section.build(host);
        const text = root.textContent ?? '';
        expect(text).to.include('Feed poller');
        expect(text).to.include('Never run');
        const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button'));
        const runNow = buttons.find((b) => b.textContent === 'Run now');
        expect(runNow).to.not.equal(undefined);
        runNow!.click();
        expect(ranJobs).to.deep.equal(['topic-sensors']);
        const pause = buttons.find((b) => b.textContent === 'Pause');
        pause!.click();
        expect(pausedCalls).to.deep.equal([['feed-poller', true]]);
    });

    it('stays hidden for non-admins', () => {
        const host = { jobs: freshAdminJobsState() } as unknown as PanelHost;
        expect(new AdminJobsSection().isVisible(host)).to.equal(false);
    });
});
