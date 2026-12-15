import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    AdminInterestOpsSection,
    type AdminInterestOpsUiState,
    freshAdminInterestOpsState,
} from '../../../src/web-components/settings/forms/admin/settings-section-admin-interest-ops';
import type { PanelHost } from '../../../src/web-components/settings/sections';

describe('admin interest ops section', () => {
    it('renders batches, resolver, promotion, and budgets with actions wired to the host', () => {
        const batchCalls: Array<[string, boolean]> = [];
        const cancelled: string[] = [];
        const resolverCalls: boolean[] = [];
        let rebuilds = 0;
        const state: AdminInterestOpsUiState = {
            ...freshAdminInterestOpsState(),
            isAdmin: true,
            data: {
                batches: [
                    {
                        id: 'batch-1',
                        fingerprintPrefix: 'abcdef012345',
                        state: 'running',
                        parsed: 10,
                        resolved: 2,
                        discovered: 1,
                        failed: 0,
                        pending: 7,
                        topicOffset: 3,
                        sourceOffset: 2,
                        createdAt: 1_700_000_000_000,
                        updatedAt: 1_700_000_000_000,
                    },
                    {
                        id: 'batch-2',
                        fingerprintPrefix: 'fedcba987654',
                        state: 'done',
                        parsed: 4,
                        resolved: 4,
                        discovered: 2,
                        failed: 0,
                        pending: 0,
                        topicOffset: 2,
                        sourceOffset: 2,
                        createdAt: 1_700_000_000_000,
                        updatedAt: 1_700_000_000_000,
                    },
                ],
                resolver: {
                    enabled: true,
                    paused: false,
                    running: true,
                    pendingSources: 4,
                    cacheTotal: 10,
                    cacheWithHost: 6,
                    cacheWithFeeds: 5,
                    cacheDueRetries: 1,
                    lastFinishedAt: 1_700_000_000_000,
                    lastDurationMs: 42,
                    lastError: null,
                    consecutiveFailures: 0,
                    batchSize: 10,
                    minDelayMs: 200,
                    hourlyLimit: 600,
                },
                promotion: {
                    enabled: true,
                    cachedBuiltAt: 1_700_000_000_000,
                    cacheAgeMs: 1000,
                    rowCount: 3,
                    reasonCounts: { 'matched interest': 2, 'followed source': 1 },
                    lastPublishAt: 1_700_000_000_000,
                    lastPublishOk: true,
                    lastPublishError: null,
                },
                budgets: {
                    importEnabled: true,
                    resolutionEnabled: true,
                    sensorsEnabled: true,
                    promotionEnabled: true,
                    decayEnabled: true,
                    maxImportsPerDay: 20,
                    maxImportanceCallsPerDay: 500,
                    importsToday: 3,
                },
            },
        };
        const host = {
            interestOps: state,
            loadAdminInterestOps: () => undefined,
            setInterestBatchPaused: (batchId: string, paused: boolean) => {
                batchCalls.push([batchId, paused]);
            },
            cancelInterestBatch: (batchId: string) => {
                cancelled.push(batchId);
            },
            setInterestResolverPaused: (paused: boolean) => {
                resolverCalls.push(paused);
            },
            rebuildInterestPromotion: () => {
                rebuilds += 1;
            },
        } as unknown as PanelHost;
        const section = new AdminInterestOpsSection();
        expect(section.isVisible(host)).to.equal(true);
        const root = section.build(host);
        const text = root.textContent ?? '';
        expect(text).to.include('Import batches');
        expect(text).to.include('pending 7');
        expect(text).to.include('Resolver queue');
        expect(text).to.include('4 pending sources');
        expect(text).to.include('Promotion lane (published to Silo)');
        expect(text).to.include('matched interest 2');
        expect(text).to.include('(ok)');
        expect(text).to.include('3 today, max 20/day');
        const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button'));
        const byText = (label: string): HTMLButtonElement => {
            const found = buttons.find((b) => b.textContent === label);
            expect(found).to.not.equal(undefined);
            return found!;
        };
        byText('Pause').click();
        expect(batchCalls).to.deep.equal([['batch-1', true]]);
        byText('Cancel import').click();
        expect(cancelled).to.deep.equal(['batch-1']);
        byText('Pause resolver').click();
        expect(resolverCalls).to.deep.equal([true]);
        byText('Rebuild promotion lane').click();
        expect(rebuilds).to.equal(1);
    });

    it('stays hidden for non-admins', () => {
        const host = { interestOps: freshAdminInterestOpsState() } as unknown as PanelHost;
        expect(new AdminInterestOpsSection().isVisible(host)).to.equal(false);
    });
});
