import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    buildProvenance,
    type ProvenanceHost,
} from '../../src/web-components/article-view/content/article-view-provenance';
import type { ArticleProvenance, EvidenceItem } from '../../src/services/api/articles/api-provenance';
import type { Board } from '../../src/packages/core/types';

const quote: EvidenceItem = { id: 'q1', articleId: 'a1', kind: 'quote', text: 'A verbatim quote.' };
const figure: EvidenceItem = { id: 'f1', articleId: 'a1', kind: 'figure', text: 'Revenue rose 42% last year.' };

function provenance(): ArticleProvenance {
    return {
        articleId: 'a1',
        source: {
            articleId: 'a1',
            feedId: 'feed-1',
            feedTitle: 'Daily News',
            sourceKind: 'rss',
            connectorId: null,
            connectorVersion: null,
            fetchMode: null,
            canonicalUrl: null,
            sourceUrl: null,
            fetchedAt: 1000,
        },
        quotes: [quote],
        figures: [figure],
        entities: [{ key: 'author:Ada', kind: 'author', label: 'Ada' }],
        otherSources: [],
    };
}

describe('article-view provenance pinning', () => {
    function render(host: ProvenanceHost): HTMLElement {
        const wrap = document.createElement('div');
        for (const node of buildProvenance(host)) wrap.appendChild(node);
        document.body.append(wrap);
        return wrap;
    }

    function stubHost(
        overrides: Partial<ProvenanceHost> = {},
    ): ProvenanceHost & { toggled: EvidenceItem[]; pinned: Array<{ board: Board; item: EvidenceItem }> } {
        const toggled: EvidenceItem[] = [];
        const pinned: Array<{ board: Board; item: EvidenceItem }> = [];
        return {
            provenance: provenance(),
            provenanceLoading: false,
            provenanceOpen: true,
            sourceInfo: null,
            evidencePickerFor: null,
            evidenceBoards: [],
            onToggleProvenance: () => {},
            onCopyProvenance: () => {},
            onToggleEvidencePicker: (item) => toggled.push(item),
            onPinEvidence: (board, item) => pinned.push({ board, item }),
            toggled,
            pinned,
            ...overrides,
        };
    }

    it('starts collapsed and expands only when clicked', () => {
        let toggles = 0;
        const wrap = render(
            stubHost({
                provenanceOpen: false,
                onToggleProvenance: () => {
                    toggles++;
                },
            }),
        );
        const text = wrap.textContent || '';
        expect(text).to.contain('Evidence');
        expect(text).not.to.contain('A verbatim quote.');
        const button = wrap.querySelector<HTMLButtonElement>('button.provenance-toggle');
        expect(button).not.to.equal(null);
        expect(button!.textContent).to.contain('Run evidence');
        expect(button!.getAttribute('aria-expanded')).to.equal('false');
        button!.click();
        expect(toggles).to.equal(1);
        wrap.remove();
    });

    it('renders source bookkeeping when present', () => {
        const wrap = render(
            stubHost({
                sourceInfo: {
                    feedId: 'feed-1',
                    connectorId: 'rss',
                    connectorVersion: '1',
                    sourceKind: 'rss',
                    lastRunAt: '2026-12-01T10:00:00Z',
                    lastError: 'HTTP 429',
                    nextAttemptAt: '2026-12-01T12:00:00Z',
                    consecutiveFailures: 3,
                    capabilities: {
                        supportsPush: false,
                        supportsAuth: false,
                        supportsIncremental: true,
                        bestEffort: true,
                    },
                },
            }),
        );
        const text = wrap.textContent || '';
        expect(text).to.contain('Connector rss v1');
        expect(text).to.contain('incremental');
        expect(text).to.contain('better-effort'.replace('better', 'best'));
        expect(text).to.contain('3 consecutive failures');
        expect(text).to.contain('Last error: HTTP 429');
        expect(text).to.contain('Last fetched');
        expect(text).to.contain('Next attempt');
        wrap.remove();
    });

    it('names a robots block distinctly from a transient failure', () => {
        const wrap = render(
            stubHost({
                sourceInfo: {
                    feedId: 'feed-1',
                    connectorId: 'rss',
                    connectorVersion: '1',
                    sourceKind: 'rss',
                    lastRunAt: '2026-12-01T10:00:00Z',
                    lastError: 'blocked by robots.txt',
                    nextAttemptAt: '2026-12-08T10:00:00Z',
                    consecutiveFailures: 4,
                    blockedByRobotsAt: '2026-12-01T10:00:00Z',
                    capabilities: {
                        supportsPush: false,
                        supportsAuth: false,
                        supportsIncremental: true,
                        bestEffort: true,
                    },
                },
            }),
        );
        const text = wrap.textContent || '';
        expect(text).to.contain("Blocked by the site's robots.txt since");
        expect(text).not.to.contain('consecutive failures');
        expect(text).not.to.contain('Last error');
        wrap.remove();
    });
});
