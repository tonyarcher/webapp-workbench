import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    AdminSearchOpsSection,
    type AdminSearchOpsUiState,
    freshAdminSearchOpsState,
} from '../../../src/web-components/settings/forms/admin/settings-section-admin-search-ops';
import type { PanelHost } from '../../../src/web-components/settings/sections';

describe('admin search ops section', () => {
    it('renders sizes, triggers, and usage with the load action wired', () => {
        let loads = 0;
        const state: AdminSearchOpsUiState = {
            ...freshAdminSearchOpsState(),
            isAdmin: true,
            data: {
                databaseBytes: 524_288_000,
                dbTriggerBytes: 629_145_600,
                articlesBytes: 104_857_600,
                articleBodiesBytes: 209_715_200,
                articleStateBytes: 314_572_800,
                searchTrgmIndexBytes: 400_000_000,
                articleCount: 1234,
                search: {
                    windowDays: 30,
                    searchCount: 100,
                    windowHits: 7,
                    plainCount: 80,
                    operatorCount: 20,
                    latencyBuckets: [
                        { label: '<50ms', count: 90 },
                        { label: '50-100ms', count: 5 },
                    ],
                    p95Bucket: '50-100ms',
                },
                triggers: [
                    {
                        name: 'Stage 1 search latency',
                        reading: '50-100ms',
                        threshold: 'p95 under 200ms at 10m documents',
                        tripped: false,
                    },
                    {
                        name: 'Stage 1 relevance',
                        reading: 'not recorded',
                        threshold: 'FTS relevance misses prompt Meilisearch/Typesense',
                        tripped: null,
                    },
                ],
            },
        };
        const host = {
            searchOps: state,
            loadAdminSearchOps: () => {
                loads += 1;
            },
        } as unknown as PanelHost;
        const section = new AdminSearchOpsSection();
        expect(section.isVisible(host)).to.equal(true);
        const root = section.build(host);
        const text = root.textContent ?? '';
        expect(text).to.include('trigram index 400.0 MB');
        expect(text).to.include('1234 articles');
        expect(text).to.include('Stage 1 search latency');
        expect(text).to.include('not measured');
        expect(text).to.include('100 searches in 30 days');
        expect(text).to.include('window-cap hits 7');
        expect(text).to.include('REINDEX INDEX CONCURRENTLY idx_articles_search_trgm');
        const load = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
            (b) => b.textContent === 'Load search ops',
        );
        expect(load).to.not.equal(undefined);
        load!.click();
        expect(loads).to.equal(1);
    });

    it('stays hidden for non-admins', () => {
        const host = { searchOps: freshAdminSearchOpsState() } as unknown as PanelHost;
        expect(new AdminSearchOpsSection().isVisible(host)).to.equal(false);
    });
});
