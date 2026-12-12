import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { findDefinitions } from '../../src/services/discover/glossary';
import {
    deleteGlossaryEntry,
    groupGlossaryByFolder,
    loadGlossaryEntries,
    saveGlossaryEntry,
} from '../../src/services/discover/glossary-store';
import { buildTermsSection, type TermsHost } from '../../src/web-components/article-view/content/article-view-terms';
import type { Article } from '../../src/packages/core/types';

function article(id: string, title: string, content: string, published = 1000): Article {
    return {
        id,
        feedId: 'feed-1',
        guid: id,
        title,
        link: 'https://example.com/' + id,
        content,
        published,
        fetchedAt: published,
        read: 1,
        starred: false,
        popularity: 0,
        hot: 0,
    };
}

describe('findDefinitions', () => {
    const library = [
        article(
            'a1',
            'Explainer',
            'The Federal Reserve (Fed) sets interest rates for the whole economy. Officials said the Fed kept rates steady this week.',
        ),
        article(
            'a2',
            'Markets',
            'Markets fell after the Fed said it would hold rates. Quantitative easing means the central bank buys bonds to support lending.',
        ),
        article(
            'a3',
            'Current',
            'The Fed announced a new facility today. Another long sentence mentions the Fed only in passing while markets digest the news at length.',
        ),
    ];

    it('ranks acronym expansions above definitions and mentions', () => {
        const hits = findDefinitions('Fed', library, 'current');
        expect(hits[0]?.kind).to.equal('expansion');
        expect(hits[0]?.articleId).to.equal('a1');
    });

    it('finds definition sentences for phrases', () => {
        const hits = findDefinitions('quantitative easing', library);
        expect(hits[0]?.kind).to.equal('definition');
        expect(hits[0]?.articleId).to.equal('a2');
    });

    it('excludes the article being explained', () => {
        const hits = findDefinitions('Fed', library, 'a1');
        expect(hits.some((h) => h.articleId === 'a1')).to.equal(false);
    });

    it('returns empty when the term is nowhere in the library', () => {
        expect(findDefinitions('nonexistentterm', library)).to.deep.equal([]);
    });
});

describe('glossary store', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('round-trips entries and groups by folder', () => {
        saveGlossaryEntry({
            term: 'Fed',
            text: 'Federal Reserve',
            articleId: 'a1',
            folderId: 'fo1',
            folderTitle: 'Markets',
        });
        saveGlossaryEntry({
            term: 'QE',
            text: 'Quantitative easing',
            articleId: 'a2',
            folderId: null,
            folderTitle: null,
        });
        const loaded = loadGlossaryEntries();
        expect(loaded.length).to.equal(2);
        const groups = groupGlossaryByFolder(loaded);
        expect(groups[0]?.folderTitle).to.equal('Markets');
        expect(groups[groups.length - 1]?.folderTitle).to.equal(null);
    });

    it('dedupes by term and article, and deletes by id', () => {
        saveGlossaryEntry({ term: 'Fed', text: 'v1', articleId: 'a1', folderId: null, folderTitle: null });
        saveGlossaryEntry({ term: 'Fed', text: 'v2', articleId: 'a1', folderId: null, folderTitle: null });
        expect(loadGlossaryEntries().length).to.equal(1);
        expect(loadGlossaryEntries()[0]?.text).to.equal('v2');
        const id = loadGlossaryEntries()[0]!.id;
        deleteGlossaryEntry(id);
        expect(loadGlossaryEntries()).to.deep.equal([]);
    });
});

describe('buildTermsSection', () => {
    function stubHost(overrides: Partial<TermsHost> = {}): TermsHost & { explained: string[]; saved: string[] } {
        const explained: string[] = [];
        const saved: string[] = [];
        return {
            article: article('cur', 'Current', 'The Fed and NASA announced a joint program today.'),
            explainedTerm: null,
            termHits: [],
            termLoading: false,
            onExplainTerm: (term) => explained.push(term),
            onSaveTermHit: (hit) => saved.push(hit.articleId),
            onOpenTermSource: () => {},
            explained,
            saved,
            ...overrides,
        };
    }

    it('renders acronym chips that explain on click', () => {
        const host = stubHost();
        const wrap = document.createElement('div');
        for (const node of buildTermsSection(host)) wrap.appendChild(node);
        const chips = wrap.querySelectorAll('.term-chip');
        expect(chips.length).to.be.greaterThan(0);
        (chips[0] as HTMLButtonElement).click();
        expect(host.explained.length).to.equal(1);
    });

    it('renders cited hits with save actions', () => {
        const host = stubHost({
            explainedTerm: 'Fed',
            termHits: [
                {
                    text: 'The Federal Reserve (Fed) sets rates.',
                    articleId: 'a1',
                    articleTitle: 'Explainer',
                    feedId: 'f1',
                    publishedAt: 1000,
                    kind: 'expansion',
                },
            ],
        });
        const wrap = document.createElement('div');
        for (const node of buildTermsSection(host)) wrap.appendChild(node);
        expect(wrap.querySelector('.term-hit-text')?.textContent).to.contain('Federal Reserve');
        (wrap.querySelector('.term-hit-save') as HTMLButtonElement).click();
        expect(host.saved).to.deep.equal(['a1']);
    });
});
