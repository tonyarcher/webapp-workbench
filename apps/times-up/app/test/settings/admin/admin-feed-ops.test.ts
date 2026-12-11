import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import { sourcesApi } from '../../../src/services/api';
import {
    AdminFeedOpsSection,
    freshAdminFeedOpsState,
    previewFeedBulkRemove,
    type AdminFeedOpsHost,
    type AdminFeedOpsUiState,
} from '../../../src/web-components/settings/forms/settings-section-admin-feed-ops';
import type { PanelHost } from '../../../src/web-components/settings/sections';

describe('admin feed ops section', () => {
    it('renders ops rows and wires pause/refetch actions to the host', () => {
        const pausedCalls: Array<[string, boolean]> = [];
        const refetches: string[] = [];
        const state: AdminFeedOpsUiState = {
            ...freshAdminFeedOpsState(),
            isAdmin: true,
            summary: { totalFeeds: 2, pausedCount: 0, failingCount: 1, movedCount: 1, stalest: [] },
            rows: [
                {
                    feedId: 'feed-1',
                    title: 'Reuters',
                    host: 'reuters.com',
                    lastFetchedAt: 1_700_000_000_000,
                    lastError: 'timeout',
                    consecutiveFailures: 3,
                    nextAttemptAt: null,
                    hasEtag: true,
                    hasLastModified: false,
                    paused: false,
                    movedToUrlPresent: false,
                    articleCount: 42,
                },
                {
                    feedId: 'feed-2',
                    title: 'Moved Blog',
                    host: 'blog.example',
                    lastFetchedAt: null,
                    lastError: null,
                    consecutiveFailures: 0,
                    nextAttemptAt: null,
                    hasEtag: false,
                    hasLastModified: false,
                    paused: true,
                    movedToUrlPresent: true,
                    articleCount: 7,
                },
            ],
        };
        const host = {
            feedOps: state,
            loadAdminFeedOps: () => undefined,
            setFeedPaused: (feedId: string, paused: boolean) => {
                pausedCalls.push([feedId, paused]);
            },
            refetchFeed: (feedId: string) => {
                refetches.push(feedId);
            },
            acceptFeedMoved: () => undefined,
            skipFeedMoved: () => undefined,
            previewFeedBulkRemove: () => undefined,
            applyFeedBulkRemove: () => undefined,
        } as unknown as PanelHost;
        const section = new AdminFeedOpsSection();
        expect(section.isVisible(host)).to.equal(true);
        const root = section.build(host);
        const text = root.textContent ?? '';
        expect(text).to.include('Reuters');
        expect(text).to.include('Failing (3x)');
        expect(text).to.include('Moved Blog');
        const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button'));
        buttons.find((b) => b.textContent === 'Refetch')!.click();
        expect(refetches).to.deep.equal(['feed-1']);
        buttons.find((b) => b.textContent === 'Pause')!.click();
        expect(pausedCalls).to.deep.equal([['feed-1', true]]);
        expect(text).to.include('Moved URL');
    });

    it('stays hidden for non-admins', () => {
        const host = { feedOps: freshAdminFeedOpsState() } as unknown as PanelHost;
        expect(new AdminFeedOpsSection().isVisible(host)).to.equal(false);
    });
});
describe('bulk remove preview staging', () => {
    const originalPreview = sourcesApi.adminFeedsBulkPreview;

    afterEach(() => {
        sourcesApi.adminFeedsBulkPreview = originalPreview;
    });

    it('stages ids and token from the preview response', async () => {
        const seen: string[][] = [];
        sourcesApi.adminFeedsBulkPreview = async (ids: string[]) => {
            seen.push(ids);
            return { feedCount: 1, subscriptionCount: 2, articleCount: 9, confirmToken: 'tok-1' };
        };
        const host: AdminFeedOpsHost = {
            feedOps: {
                ...freshAdminFeedOpsState(),
                isAdmin: true,
                selected: { 'feed-1': true, 'feed-2': false },
            },
        };

        await previewFeedBulkRemove(host);

        expect(seen).to.deep.equal([['feed-1']]);
        expect(host.feedOps.bulkPreview?.confirmToken).to.equal('tok-1');
        expect(host.feedOps.bulkIds).to.deep.equal(['feed-1']);
    });

    it('clears a stale staged preview when the selection is emptied', async () => {
        const host: AdminFeedOpsHost = {
            feedOps: {
                ...freshAdminFeedOpsState(),
                isAdmin: true,
                selected: {},
                bulkPreview: { feedCount: 1, subscriptionCount: 1, articleCount: 1, confirmToken: 'stale' },
                bulkIds: ['feed-9'],
            },
        };

        await previewFeedBulkRemove(host);

        expect(host.feedOps.bulkPreview).to.equal(null);
        expect(host.feedOps.bulkIds).to.deep.equal([]);
        expect(host.feedOps.statusError).to.equal(true);
    });
});
