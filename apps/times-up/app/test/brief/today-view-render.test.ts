import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/today-view/today-view';
import { bustCounts, queryClient } from '../../src/packages/data/query';
import { getScopedItem, removeScopedItem, setScopedItem } from '../../src/services/account-scope';
import { setActiveAccount } from '../../src/db/db';
import type { Article, Feed, Folder, SavedArticleSnapshot } from '../../src/packages/core/types';

const EXPECTED_SECTION_ARTICLE_COUNT = 3;
const SECONDS_PER_HOUR = 3600;
const MILLIS_PER_SECOND = 1000;
const POLL_INTERVAL_MS = 20;
const DEADLINE_OFFSET_MS = 1000000;

const folder: Folder = { id: 'f1', title: 'Tech', createdAt: 1 };
const feed: Feed = {
    id: 'feed1',
    title: 'Example Feed',
    url: 'https://example.com/rss',
    folderIds: ['f1'],
    unread: 1,
    addedAt: 1,
};
const article: Article = {
    id: 'a1',
    feedId: feed.id,
    guid: 'g1',
    title: 'A considered story',
    link: 'https://example.com/story',
    summary:
        'A calm, readable summary that gives the story room to breathe. It keeps going for several sentences so the collapsed state has something meaningful to hide behind the chevron handle, and the reader can switch between the compact and full versions without losing their place.',
    content: '<p><img src="https://example.com/story.jpg" alt=""></p><p>Some article text.</p>',
    published: Date.now(),
    fetchedAt: Date.now(),
    read: 0,
    starred: false,
    popularity: 3,
    hot: 5,
};

function json(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

function todayKey(): string {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date.toISOString().slice(0, 10);
}

async function waitFor(done: () => boolean): Promise<void> {
    const deadline = Date.now() + DEADLINE_OFFSET_MS;
    while (Date.now() < deadline) {
        if (done()) return;
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    throw new Error('timed out waiting for Today view');
}

describe('today reading view', function () {
    const originalFetch = globalThis.fetch;
    let articlePageFetches = 0;
    let savedItems: SavedArticleSnapshot[] = [];
    let laneRows: Array<{ articleId: string; title: string; score: number; reason: string; sourceLabel?: string }> = [];

    beforeEach(() => {
        queryClient.clear();
        bustCounts();
        setActiveAccount('test-user');
        articlePageFetches = 0;
        savedItems = [];
        laneRows = [];
        localStorage.setItem(
            'times-up.auth.tokens',
            JSON.stringify({
                access: 't',
                refresh: 'r',
                exp: Math.floor(Date.now() / MILLIS_PER_SECOND) + SECONDS_PER_HOUR,
            }),
        );
        setScopedItem(
            'times-up:today-settings',
            JSON.stringify({ excludedFolderIds: [], perFolder: 5, unreadOnly: false, listView: 'medium' }),
        );
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes('/library/folders')) return json({ folders: [folder], savedSearches: [] });
            if (url.includes('/library/feeds')) return json({ feeds: [feed] });
            if (url.includes('/library/counts')) return json({ counts: {} });
            const read = { ...article, id: 'read-1', guid: 'read-1', title: 'Already read', read: 1 as const };
            const short = {
                ...article,
                id: 'short-1',
                guid: 'short-1',
                title: 'A very short story',
                summary: 'Short. Read More',
            };
            if (url.includes('/saved-articles')) return json({ items: savedItems });
            if (url.includes('/interests/lane')) return json({ builtAt: 1, rows: laneRows });
            if (url.includes('/articles/lane1')) return json({ ...article, id: 'lane1', title: 'Promoted story' });
            if (url.includes('/articles/state')) return json({ ok: true, updated: 1 });
            if (url.includes('/articles?')) {
                articlePageFetches++;
                return json({ items: [article, read, short], nextCursor: null });
            }
            if (url.includes('/excerpt')) return json({ excerpt: '' });
            return json({});
        };
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        localStorage.removeItem('times-up.auth.tokens');
        removeScopedItem('times-up:today-settings');
        removeScopedItem('times-up:today-medium-migrated');
        removeScopedItem('times-up:promoted-dismissed:' + todayKey());
        setActiveAccount(null);
    });

    it('shows promoted rows above folders and dismisses them for the day', async () => {
        laneRows = [
            {
                articleId: 'lane1',
                title: 'Promoted story',
                score: 1,
                reason: 'followed source: Reuters',
                sourceLabel: 'Reuters',
            },
        ];
        const view = document.createElement('today-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => Boolean(view.shadowRoot?.querySelector('.promoted-row')));
            const root = view.shadowRoot!;
            expect(root.querySelector('.promoted-title')?.textContent).to.equal('Promoted story');
            expect(root.querySelector('.promoted-reason')?.textContent).to.equal('followed source: Reuters');
            expect(
                root.querySelector('.promoted-section')?.nextElementSibling?.classList.contains('today-section'),
            ).to.equal(true);
            root.querySelector<HTMLButtonElement>('.promoted-dismiss')!.click();
            expect(root.querySelector('.promoted-row')).to.equal(null);
            expect(getScopedItem('times-up:promoted-dismissed:' + todayKey())).to.contain('lane1');
        } finally {
            view.remove();
        }
    });

    it('renders sectioned medium rows with image, summary, and source controls', async () => {
        const view = document.createElement('today-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => Boolean(view.shadowRoot?.querySelector('.medium-row')));
            const root = view.shadowRoot!;
            expect(root.querySelectorAll('.today-section').length).to.equal(1);
            expect(root.querySelector('.section-head')?.textContent).to.equal('Tech');
            expect(root.querySelector('.medium-title')?.textContent).to.equal(article.title);
            expect(root.querySelector('.medium-summary')?.textContent).to.equal(article.summary);
            expect(root.querySelector('.medium-img')).to.not.equal(null);
            expect(root.querySelector('.feed-label')?.textContent).to.equal(feed.title);
            const row = root.querySelector('.medium-row')!;
            const star = root.querySelector<HTMLButtonElement>('.star-overlay')!;
            expect(star.getAttribute('aria-label')).to.equal('Star');
            expect(star.parentElement?.classList.contains('medium-actions')).to.equal(true);
            expect(row.querySelector('.medium-footer .star')).to.equal(null);
            const bookmark = root.querySelector<HTMLButtonElement>('.bookmark-overlay')!;
            expect(bookmark.getAttribute('aria-label')).to.equal('Save for later');
            expect(bookmark.getAttribute('aria-pressed')).to.equal('false');
            const fetchesBeforeActions = articlePageFetches;
            star.click();
            bookmark.click();
            expect(star.getAttribute('aria-label')).to.equal('Unstar');
            expect(bookmark.getAttribute('aria-pressed')).to.equal('true');
            expect(articlePageFetches).to.equal(fetchesBeforeActions);
            expect(root.querySelector<HTMLSelectElement>('.view-mode select')?.value).to.equal('medium');
            expect(root.querySelector('.unread-toggle')).to.equal(null);
            expect(root.querySelectorAll('.medium-row').length).to.equal(2);
            expect(root.textContent).to.not.contain('Already read');
            expect(root.textContent).to.not.contain('Read More');
            await waitFor(() => !(root.querySelector<HTMLButtonElement>('.expand-handle')?.disabled ?? true));
            const handles = [...root.querySelectorAll<HTMLButtonElement>('.expand-handle')];
            expect(handles.length).to.equal(2);
            expect(handles[1]?.disabled).to.equal(true);
            const handle = handles[0]!;
            expect(handle.getAttribute('aria-label')).to.equal('Show more');
            expect(handle.getAttribute('aria-expanded')).to.equal('false');
            expect(handle.dataset['direction']).to.equal('down');
            expect(handle.querySelector('path')?.getAttribute('d')).to.equal('M4 6.5 8 10.5 12 6.5');
            handle.click();
            expect(row.classList.contains('expanded')).to.equal(true);
            expect(handle.getAttribute('aria-label')).to.equal('Show less');
            expect(handle.getAttribute('aria-expanded')).to.equal('true');
            expect(handle.dataset['direction']).to.equal('up');
            expect(handle.querySelector('path')?.getAttribute('d')).to.equal('M4 9.5 8 5.5 12 9.5');
        } finally {
            view.remove();
        }
    });

    it('syncs bookmarks saved from the reader without refetching', async function () {
        const view = document.createElement('today-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => Boolean(view.shadowRoot?.querySelector('.bookmark-overlay')));
            const bookmark = view.shadowRoot!.querySelector<HTMLButtonElement>('.bookmark-overlay')!;
            expect(bookmark.getAttribute('aria-pressed')).to.equal('false');
            savedItems = [{ id: 'saved-1', articleId: article.id, title: article.title, savedAt: 1 }];
            const fetchesBefore = articlePageFetches;
            window.dispatchEvent(new Event('saved-articles-changed'));
            await waitFor(() => bookmark.getAttribute('aria-pressed') === 'true');
            expect(articlePageFetches).to.equal(fetchesBefore);
        } finally {
            view.remove();
        }
    });

    it('VIEW1: groups capped per-folder sections, honors exclusions, refreshes on events', async () => {
        const folderA: Folder = { id: 'fa', title: 'World', createdAt: 1 };
        const folderB: Folder = { id: 'fb', title: 'Tech', createdAt: 2 };
        const feedA: Feed = {
            id: 'feeda',
            title: 'Reuters',
            url: 'https://a.example',
            folderIds: ['fa'],
            unread: 0,
            addedAt: 1,
        };
        const feedB: Feed = {
            id: 'feedb',
            title: 'The Verge',
            url: 'https://b.example',
            folderIds: ['fb'],
            unread: 0,
            addedAt: 1,
        };
        const now = Date.now();
        let articles: Article[] = [
            { ...article, id: 'a1', feedId: 'feeda', title: 'A hot 1', hot: 9, published: now },
            { ...article, id: 'a2', feedId: 'feeda', title: 'A hot 2', hot: 8, published: now },
            { ...article, id: 'a3', feedId: 'feeda', title: 'A cold', hot: 1, published: now },
            { ...article, id: 'a4', feedId: 'feeda', title: 'A lowest', hot: 0, published: now },
            { ...article, id: 'b1', feedId: 'feedb', title: 'B story', hot: 5, published: now },
        ];
        setScopedItem(
            'times-up:today-settings',
            JSON.stringify({ excludedFolderIds: [], perFolder: 3, unreadOnly: false, listView: 'headline' }),
        );
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes('/library/folders')) return json({ folders: [folderA, folderB], savedSearches: [] });
            if (url.includes('/library/feeds')) return json({ feeds: [feedA, feedB] });
            if (url.includes('/library/counts')) return json({ counts: {} });
            if (url.includes('/saved-articles')) return json({ items: [] });
            if (url.includes('/interests/lane')) return json({ builtAt: 1, rows: [] });
            if (url.includes('/articles/state')) return json({ ok: true, updated: 1 });
            if (url.includes('/articles?')) return json({ items: articles, nextCursor: null });
            if (url.includes('/excerpt')) return json({ excerpt: '' });
            return json({});
        };

        const view = document.createElement('today-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => view.shadowRoot!.querySelectorAll('.today-section').length === 2);
            const root = view.shadowRoot!;
            // Sections follow sidebar order.
            expect([...root.querySelectorAll('.section-head')].map((n) => n.textContent)).to.deep.equal([
                'World',
                'Tech',
            ]);
            // Per-folder cap holds; the hottest rows in each folder win.
            const sections = [...root.querySelectorAll('.today-section')];
            expect(sections[0]!.querySelector('.section-articles')!.children.length).to.equal(
                EXPECTED_SECTION_ARTICLE_COUNT,
            );
            expect(sections[1]!.querySelector('.section-articles')!.children.length).to.equal(1);
            expect(sections[0]!.querySelector('.title')?.textContent).to.equal('A hot 1');
            expect(root.textContent).to.not.contain('A lowest');

            // Excluded folders are absent after a settings change.
            setScopedItem(
                'times-up:today-settings',
                JSON.stringify({ excludedFolderIds: ['fb'], perFolder: 3, unreadOnly: false, listView: 'headline' }),
            );
            window.dispatchEvent(new CustomEvent('today-settings-changed'));
            await waitFor(() => view.shadowRoot!.querySelectorAll('.today-section').length === 1);
            expect(view.shadowRoot!.querySelector('.section-head')?.textContent).to.equal('World');

            // Live refresh on article-read.
            articles = [...articles, { ...article, id: 'a5', feedId: 'feeda', title: 'Fresh read', hot: 100 }];
            window.dispatchEvent(new Event('article-read'));
            await waitFor(() => Boolean(view.shadowRoot!.textContent?.includes('Fresh read')));

            // Live refresh on feeds-refreshed.
            articles = [...articles, { ...article, id: 'a6', feedId: 'feeda', title: 'Fresh feed', hot: 101 }];
            window.dispatchEvent(new Event('feeds-refreshed'));
            await waitFor(() => Boolean(view.shadowRoot!.textContent?.includes('Fresh feed')));
        } finally {
            view.remove();
        }
    });

    it('renders a mark-read button per section and posts only that section unread ids', async () => {
        const stateBodies: unknown[] = [];
        globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.includes('/library/folders'))
                return json({ folders: [folder, { id: 'f2', title: 'World', createdAt: 2 }], savedSearches: [] });
            if (url.includes('/library/feeds'))
                return json({ feeds: [feed, { ...feed, id: 'feed2', title: 'World Feed', folderIds: ['f2'] }] });
            if (url.includes('/library/counts')) return json({ counts: {} });
            if (url.includes('/saved-articles')) return json({ items: [] });
            if (url.includes('/interests/lane')) return json({ builtAt: 1, rows: [] });
            if (url.includes('/articles/state')) {
                stateBodies.push(JSON.parse(String(init?.body ?? '{}')));
                return json({ ok: true, updated: 1 });
            }
            if (url.includes('/articles?')) {
                return json({
                    items: [
                        article,
                        { ...article, id: 'a2', guid: 'g2', feedId: 'feed2', title: 'World story', read: 0 },
                        { ...article, id: 'a3', guid: 'g3', feedId: 'feed2', title: 'World read', read: 1 },
                    ],
                    nextCursor: null,
                });
            }
            if (url.includes('/excerpt')) return json({ excerpt: '' });
            return json({});
        };

        const view = document.createElement('today-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => view.shadowRoot!.querySelectorAll('.today-section').length === 2);
            const sections = [...view.shadowRoot!.querySelectorAll<HTMLElement>('.today-section')];
            const techBtn = sections[0]!.querySelector<HTMLButtonElement>('.section-mark-btn');
            const worldBtn = sections[1]!.querySelector<HTMLButtonElement>('.section-mark-btn');
            expect(techBtn?.textContent).to.equal('Mark read');
            expect(techBtn?.disabled).to.equal(false);
            expect(worldBtn?.disabled).to.equal(false);

            techBtn!.click();
            await waitFor(() => stateBodies.length > 0);
            expect(stateBodies[0]).to.deep.equal({ updates: [{ id: 'a1', read: true }] });
        } finally {
            view.remove();
        }
    });

    it('VIEW1: shows empty-day copy when nothing is unread today', async () => {
        globalThis.fetch = async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes('/library/folders')) return json({ folders: [folder], savedSearches: [] });
            if (url.includes('/library/feeds')) return json({ feeds: [feed] });
            if (url.includes('/library/counts')) return json({ counts: {} });
            if (url.includes('/saved-articles')) return json({ items: [] });
            if (url.includes('/interests/lane')) return json({ builtAt: 1, rows: [] });
            if (url.includes('/articles?')) return json({ items: [], nextCursor: null });
            if (url.includes('/excerpt')) return json({ excerpt: '' });
            return json({});
        };

        const view = document.createElement('today-view');
        document.body.appendChild(view);
        try {
            await waitFor(() =>
                Boolean(view.shadowRoot!.querySelector('.empty')?.textContent?.includes('Nothing unread today')),
            );
            expect(view.shadowRoot!.querySelector('.empty')?.textContent).to.contain('Nothing unread today');
            expect(view.shadowRoot!.querySelectorAll('.today-section').length).to.equal(0);
        } finally {
            view.remove();
        }
    });

    it('keeps the other view modes available', async () => {
        const view = document.createElement('today-view');
        document.body.appendChild(view);
        try {
            await waitFor(() => Boolean(view.shadowRoot?.querySelector('.medium-row')));
            const select = view.shadowRoot!.querySelector<HTMLSelectElement>('.view-mode select')!;
            select.value = 'detailed';
            select.dispatchEvent(new Event('change'));
            await waitFor(() => Boolean(view.shadowRoot?.querySelector('.detail-body')));
            expect(view.shadowRoot!.querySelector('.medium-row')).to.equal(null);
        } finally {
            view.remove();
        }
    });
});
