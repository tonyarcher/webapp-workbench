import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    buildCompanion,
    companionSeedQuestion,
    type CompanionHost,
} from '../../src/web-components/article-view/signals/article-view-companion';
import {
    toggleCompanionAction,
    type ArticleViewActionsHost,
} from '../../src/web-components/article-view/chrome/article-view-actions';
import type { Article, AskResult } from '../../src/packages/core/types';

const related: AskResult = {
    articleId: 'a2',
    title: 'Grid storage rivals weigh in',
    text: 'Correction: an earlier version understated the battery cost by half.',
    score: 0.82,
    feedTitle: 'Energy Wire',
    publishedAt: 1_700_000_000_000,
};

function stubHost(overrides: Partial<CompanionHost> = {}): CompanionHost & { opened: AskResult[]; toggles: number } {
    const host = {
        companionOpen: false,
        companionLoading: false,
        companionResults: null as AskResult[] | null,
        companionError: null as string | null,
        opened: [] as AskResult[],
        toggles: 0,
        onToggleCompanion() {
            host.toggles++;
        },
        onOpenCompanionResult(result: AskResult) {
            host.opened.push(result);
        },
        ...overrides,
    };
    return host;
}

function render(host: CompanionHost): HTMLElement {
    const wrap = document.createElement('div');
    for (const node of buildCompanion(host)) wrap.appendChild(node);
    document.body.append(wrap);
    return wrap;
}

describe('reading companion', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('renders the toggle collapsed by default', () => {
        const host = stubHost();
        const wrap = render(host);
        const toggle = wrap.querySelector<HTMLButtonElement>('.companion-toggle');
        expect(toggle?.textContent).to.contain('What my other feeds say');
        expect(toggle?.getAttribute('aria-expanded')).to.equal('false');
        expect(wrap.querySelector('.companion-list')).to.equal(null);
        toggle!.click();
        expect(host.toggles).to.equal(1);
    });

    it('renders cited results with a correction badge and opens the exact row', () => {
        const host = stubHost({ companionOpen: true, companionResults: [related] });
        const wrap = render(host);
        expect(wrap.querySelector('.companion-badge')?.textContent).to.equal('Correction');
        expect(wrap.querySelector('.companion-meta')?.textContent).to.contain('Energy Wire');
        expect(wrap.querySelector('.companion-meta')?.textContent).to.contain('82% match');
        expect(wrap.querySelector('blockquote')?.textContent).to.contain('Correction: an earlier version');
        (wrap.querySelector('.companion-open') as HTMLButtonElement).click();
        expect(host.opened.map((r) => r.articleId)).to.deep.equal(['a2']);
    });

    it('renders the empty state when no related coverage exists', () => {
        const host = stubHost({ companionOpen: true, companionResults: [] });
        const wrap = render(host);
        expect(wrap.querySelector('.companion-empty')?.textContent).to.contain('No related coverage');
    });

    it('seeds related coverage from top keywords, falling back to the title', () => {
        expect(
            companionSeedQuestion('Cellnex deploys Two TETRA Networks', ['cellnex', 'tetra', 'networks', 'andalusia']),
        ).to.equal('cellnex tetra networks');
        expect(companionSeedQuestion('Cellnex deploys Two TETRA Networks', [])).to.equal(
            'Cellnex deploys Two TETRA Networks',
        );
        expect(companionSeedQuestion(undefined, ['  ', 'grid'])).to.equal('grid');
    });

    it('toggle action opens without fetching when results are already loaded', () => {
        let paints = 0;
        const host = {
            article: { id: 'a1', title: 'Grid storage advances' } as Article,
            companionOpen: false,
            companionLoading: false,
            companionResults: [] as AskResult[],
            companionError: null,
            isConnected: true,
            paint() {
                paints++;
            },
        } as unknown as ArticleViewActionsHost;
        toggleCompanionAction(host);
        expect(host.companionOpen).to.equal(true);
        expect(paints).to.equal(1);
    });
});
