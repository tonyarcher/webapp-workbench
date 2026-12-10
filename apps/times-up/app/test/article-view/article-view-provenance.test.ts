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
            sourceInfo: null,
            evidencePickerFor: null,
            evidenceBoards: [],
            onCopyProvenance: () => {},
            onToggleEvidencePicker: (item) => toggled.push(item),
            onPinEvidence: (board, item) => pinned.push({ board, item }),
            toggled,
            pinned,
            ...overrides,
        };
    }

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

    it('omits the source section without source info', () => {
        const wrap = render(stubHost());
        expect(wrap.textContent || '').to.not.contain('consecutive failures');
        wrap.remove();
    });

    it('renders a pin button per quote and figure', () => {
        const host = stubHost();
        const wrap = render(host);
        const pins = wrap.querySelectorAll('.provenance-pin');
        expect(pins.length).to.equal(2);
        expect(pins[0]?.getAttribute('aria-label')).to.equal('Pin this quote to a board');
        expect(pins[1]?.getAttribute('aria-label')).to.equal('Pin this figure to a board');
        wrap.remove();
    });

    it('renders linked entities with their dossier keys', () => {
        const wrap = render(stubHost());
        const entity = wrap.querySelector('.provenance-entity');
        expect(entity?.textContent).to.equal('Ada');
        expect((entity as HTMLElement).dataset['entityKey']).to.equal('author:Ada');
        expect(wrap.querySelector('.provenance-others')).to.equal(null);
        wrap.remove();
    });

    it('renders other source rows for the same story', () => {
        const data = provenance();
        data.otherSources = [{ ...data.source, articleId: 'a2', feedTitle: 'Other Paper' }];
        const wrap = render(stubHost({ provenance: data }));
        const other = wrap.querySelector('.provenance-other');
        expect(other?.textContent).to.equal('Other Paper');
        expect((other as HTMLElement).dataset['articleId']).to.equal('a2');
        wrap.remove();
    });

    it('asks the host to toggle the picker for the clicked item', () => {
        const host = stubHost();
        const wrap = render(host);
        (wrap.querySelectorAll('.provenance-pin')[1] as HTMLButtonElement).click();
        expect(host.toggled.map((x) => x.id)).to.deep.equal(['f1']);
        wrap.remove();
    });

    it('renders board choices and pins to the clicked board', () => {
        const board: Board = { id: 'b1', title: 'Case A', createdAt: 1000 };
        const host = stubHost({ evidencePickerFor: 'q1', evidenceBoards: [board] });
        const wrap = render(host);
        const choice = wrap.querySelector('.evidence-picker-board') as HTMLButtonElement;
        expect(choice.textContent).to.equal('Case A');
        choice.click();
        expect(host.pinned.length).to.equal(1);
        expect(host.pinned[0]?.board.id).to.equal('b1');
        expect(host.pinned[0]?.item.id).to.equal('q1');
        wrap.remove();
    });
});
