import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    buildContentNodes,
    buildKeyLines,
    type ArticleViewContentHost,
} from '../../src/web-components/article-view/content/article-view-content';
import type { ReadingDepth } from '../../src/services/content/reading-depth';
import {
    loadFeedFoldersAction,
    type ReadingDepthHost,
} from '../../src/web-components/article-view/reading/article-view-reading-depth';
import { readingDepthFor } from '../../src/services/content/reading-depth';
import type { Article, RowHighlight } from '../../src/packages/core/types';

const TOKEN_TTL_SECONDS = 3600;
const MS_PER_SECOND = 1000;
const BLOCKQUOTE_COUNT = 3;

const article = {
    id: 'a1',
    title: 'A story',
    summary: 'A short summary.',
    content: '<p>Full body text.</p>',
} as unknown as Article;

const highlight: RowHighlight = {
    available: true,
    interesting: 0.5,
    spam: 0,
    excerpts: [
        { index: 0, text: 'First line.', score: 0.9 },
        { index: 1, text: 'Second line.', score: 0.8 },
        { index: 2, text: 'Third line.', score: 0.7 },
    ],
};

function host(depth: ReadingDepth): ArticleViewContentHost {
    return {
        article,
        keywords: [],
        highlightsOn: true,
        keyLines: highlight,
        keyLinesLoading: false,
        readingDepth: depth,
        onToggleKeyLines: () => {},
    };
}

function mount(nodes: Node[]): HTMLElement {
    const wrap = document.createElement('div');
    document.body.append(wrap);
    for (const node of nodes) wrap.appendChild(node);
    return wrap;
}

describe('article-view reading depth rendering', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('skim shows one key line and collapses the body behind Show full article', () => {
        let shown = 0;
        const wrap = mount(
            buildContentNodes(article, '<p>Full body text.</p>', undefined, false, 'skim', () => {
                shown++;
            }),
        );
        expect(wrap.querySelector('.content')).to.equal(null);
        expect(wrap.querySelector('.content-summary')?.textContent).to.contain('A short summary.');
        const button = wrap.querySelector<HTMLButtonElement>('.skim-more');
        expect(button?.textContent).to.contain('Show full article');
        button!.click();
        expect(shown).to.equal(1);
        const keyWrap = mount(buildKeyLines(host('skim')));
        expect(keyWrap.querySelectorAll('blockquote').length).to.equal(1);
    });

    it('standard shows all key lines and the full body', () => {
        const wrap = mount(buildContentNodes(article, '<p>Full body text.</p>', undefined, false, 'standard'));
        expect(wrap.querySelector('.content')?.textContent).to.contain('Full body text.');
        expect(wrap.querySelector('.skim-more')).to.equal(null);
        const keyWrap = mount(buildKeyLines(host('standard')));
        expect(keyWrap.querySelectorAll('blockquote').length).to.equal(BLOCKQUOTE_COUNT);
    });
    it('deep folder default auto-opens the companion once feed folders load', async () => {
        const realFetch = window.fetch;
        const b64url = (value: string) => btoa(value).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
        const exp = Math.floor(Date.now() / MS_PER_SECOND) + TOKEN_TTL_SECONDS;
        const token = [b64url('{"alg":"RS256"}'), b64url(JSON.stringify({ sub: 'u1', exp })), 'sig'].join('.');
        localStorage.setItem('times-up.auth.tokens', JSON.stringify({ access: token, refresh: 'r', exp }));
        window.fetch = (async () =>
            new Response(
                JSON.stringify({
                    feeds: [
                        {
                            id: 'feed1',
                            title: 'Feed One',
                            url: 'https://example.com',
                            folderIds: ['f1'],
                            unread: 0,
                            addedAt: 0,
                        },
                    ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
            )) as typeof fetch;
        try {
            let hostPaints = 0;
            const host = {
                article: { id: 'a1', feedId: 'feed1' } as Article,
                isConnected: true,
                readingDepthSession: null,
                readingDepthSettings: { default: 'standard' as const, folders: { f1: 'deep' as const } },
                feedFolderById: new Map<string, string | null>(),
                companionOpen: false,
                companionLoading: false,
                companionResults: [] as never[],
                paint() {
                    hostPaints++;
                },
            };
            Object.defineProperty(host, 'readingDepth', {
                get: () => readingDepthFor(host.readingDepthSettings, host.feedFolderById.get('feed1') ?? null),
            });
            await loadFeedFoldersAction(host as unknown as ReadingDepthHost);
            expect(host.feedFolderById.get('feed1')).to.equal('f1');
            expect(host.companionOpen).to.equal(true);
            expect(hostPaints).to.be.greaterThan(0);
        } finally {
            window.fetch = realFetch;
            localStorage.removeItem('times-up.auth.tokens');
        }
    });
});
