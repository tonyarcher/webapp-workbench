import {
    addFeed,
    createSavedSearch,
    exportOpmlFile,
    importOpmlFile,
    setFeedFolderMembership,
    setSavedSearchAlert,
    syncAllFeeds,
} from '../../packages/data/mutations';
import {
    type BundleJson,
    type DiscoveredFeed,
    type FeedDuplicateGroupJson,
    type FeedPreviewJson,
} from '../../services/api';
import { archiveToText, buildArchive, parseArchive } from '../../services/export/portable-export';
import { importArchive, isArchiveFile } from '../../services/export/archive-import';
import { loadMuteRules, saveMuteRules } from '../../services/filters/mute-rules';
import { fetchLibrary } from '../../packages/data/query';
import { applySyncedSettings, collectSyncedSettings } from '../../services/syncing/settings-sync';
import { renderFeedPreview, element } from './organize-view-dom';
import { libraryApi } from '../../services/api';
import { sourcesApi, articlesApi, feedsApi } from '../../services/api';
import { bundlesApi } from '../../services/api';
import { boardsApi } from '../../services/api';
import { interestsApi } from '../../services/api/system/api-interests';

const MAX_STARRED_PAGES = 20;
const MAX_BUNDLE_FEEDS_SHOWN = 8;

/** Feed management controls that live under Organize, not General. */
export interface FeedToolsHost {
    status(text: string, error?: boolean): void;
    reload(): Promise<void>;
}

const discovered: DiscoveredFeed[] = [];
let discoverStatus = '';
let scrapeUrl = '';
let scrapeStatus = '';
let strategyCount = 0;
let dupGroups: FeedDuplicateGroupJson[] = [];
let dupStatus = '';
let bundles: BundleJson[] = [];
let bundlesStatus = '';
let feedPreview: FeedPreviewJson | null = null;
let feedPreviewStatus = '';
let addFeedUrl = '';

async function fetchAllStarredArticles() {
    const out: Array<{
        articleId: string;
        feedId?: string;
        feedTitle?: string;
        title: string;
        link?: string;
        author?: string;
        summary?: string;
        publishedAt?: number;
    }> = [];
    let cursor: string | undefined;
    for (let i = 0; i < MAX_STARRED_PAGES; i++) {
        const page = await articlesApi.page({ q: 'is:starred', limit: 200, ...(cursor ? { cursor } : {}) });
        for (const a of page.items)
            out.push({
                articleId: a.id,
                ...(a.feedId ? { feedId: a.feedId } : {}),
                ...((a as any).feedTitle ? { feedTitle: (a as any).feedTitle } : {}),
                title: a.title,
                ...(a.link ? { link: a.link } : {}),
                ...(a.author ? { author: a.author } : {}),
                ...(a.summary ? { summary: a.summary } : {}),
                ...(a.published ? { publishedAt: a.published } : {}),
            });
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
    }
    return out;
}

export function clearFeedTools(): void {
    discovered.length = 0;
    discoverStatus = '';
    scrapeStatus = '';
    scrapeUrl = '';
    strategyCount = 0;
    dupGroups = [];
    dupStatus = '';
    bundles = [];
    bundlesStatus = '';
    feedPreview = null;
    feedPreviewStatus = '';
    addFeedUrl = '';
}

export function renderFeedTools(host: FeedToolsHost): HTMLElement {
    const section = element('section', 'feed-tools');
    section.append(element('h3', undefined, 'Feed management'));
    section.append(element('p', 'intro', 'Add, discover, import and export feeds. Feed health is a separate tab.'));

    const add = element('form', 'feed-form');
    const url = element('input', 'add-url');
    url.type = 'url';
    url.placeholder = 'https://example.com/feed';
    url.value = addFeedUrl;
    url.setAttribute('data-add-url', '');
    url.setAttribute('aria-label', 'Feed URL');
    const previewBtn = element('button', 'btn', 'Preview');
    previewBtn.type = 'button';
    previewBtn.setAttribute('aria-label', 'Preview feed');
    previewBtn.addEventListener('click', async () => {
        const value = url.value.trim();
        if (!value) return;
        addFeedUrl = value;
        feedPreview = null;
        feedPreviewStatus = 'Loading preview…';
        await host.reload();
        try {
            feedPreview = await sourcesApi.previewFeed(value);
            feedPreviewStatus = '';
        } catch (err) {
            feedPreviewStatus = err instanceof Error ? err.message : 'Could not preview feed';
        }
        await host.reload();
    });
    const addBtn = element('button', 'btn primary', 'Subscribe');
    addBtn.type = 'submit';
    addBtn.setAttribute('aria-label', 'Subscribe feed');
    add.append(url, previewBtn, addBtn);
    add.addEventListener('submit', async (e) => {
        e.preventDefault();
        const value = url.value.trim();
        if (!value) return;
        try {
            await addFeed(value);
            url.value = '';
            addFeedUrl = '';
            feedPreview = null;
            feedPreviewStatus = '';
            host.status('Feed added. Syncing.');
            await syncAllFeeds();
            await host.reload();
        } catch (err) {
            host.status(err instanceof Error ? err.message : 'Could not add the feed', true);
        }
    });
    section.append(add);
    if (feedPreviewStatus) section.append(element('p', 'status', feedPreviewStatus));
    if (feedPreview) section.append(renderFeedPreview(feedPreview));

    const discover = element('form', 'feed-form');
    const site = element('input');
    site.type = 'url';
    site.placeholder = 'https://example.com';
    site.setAttribute('data-discover-url', '');
    site.setAttribute('aria-label', 'Site address');
    const find = element('button', 'btn', 'Find feeds');
    find.type = 'submit';
    discover.append(site, find);
    discover.addEventListener('submit', async (e) => {
        e.preventDefault();
        const value = site.value.trim();
        if (!value) return;
        discovered.length = 0;
        try {
            const result = await sourcesApi.discover(value);
            discovered.push(...result.feeds);
            discoverStatus = `${result.feeds.length} feeds found on ${result.siteTitle ?? value}.`;
        } catch (err) {
            discoverStatus = err instanceof Error ? err.message : 'No feeds found';
        }
        await host.reload();
    });
    section.append(discover);
    if (discoverStatus) section.append(element('p', 'status', discoverStatus));
    for (const feed of discovered) {
        const row = element('div', 'discovered');
        row.append(element('span', undefined, feed.title), element('span', 'meta', `rss | ${feed.source}`));
        if (feed.recentTitles.length) {
            row.append(element('div', 'recent-titles', feed.recentTitles.join(' · ')));
        }
        const sub = element('button', 'btn', 'Subscribe');
        sub.addEventListener('click', async () => {
            try {
                await addFeed(feed.url);
                discovered.length = 0;
                discoverStatus = '';
                host.status(`Subscribed to ${feed.title}.`);
                await syncAllFeeds();
                await host.reload();
            } catch (err) {
                host.status(err instanceof Error ? err.message : 'Could not subscribe', true);
            }
        });
        row.append(sub);
        section.append(row);
    }

    const scrape = element('form', 'feed-form');
    const page = element('input');
    page.type = 'url';
    page.value = scrapeUrl;
    page.placeholder = 'https://example.com/blog';
    page.setAttribute('data-scrape-url', '');
    page.setAttribute('aria-label', 'Page URL');
    const preview = element('button', 'btn', 'Preview');
    preview.type = 'submit';
    scrape.append(page, preview);
    scrape.addEventListener('submit', async (e) => {
        e.preventDefault();
        scrapeUrl = page.value.trim();
        if (!scrapeUrl) return;
        try {
            strategyCount = (await sourcesApi.preview(scrapeUrl)).strategies.length;
            scrapeStatus = '';
        } catch (err) {
            strategyCount = 0;
            scrapeStatus = err instanceof Error ? err.message : 'Preview failed';
        }
        await host.reload();
    });
    section.append(scrape);
    if (scrapeStatus) section.append(element('p', 'status', scrapeStatus));
    if (strategyCount) {
        section.append(element('p', undefined, `${strategyCount} strategies found.`));
        const follow = element('button', 'btn primary', 'Follow page');
        follow.addEventListener('click', async () => {
            try {
                await sourcesApi.add(scrapeUrl);
                strategyCount = 0;
                scrapeUrl = '';
                host.status('Page followed. Syncing.');
                await syncAllFeeds();
                await host.reload();
            } catch (err) {
                host.status(err instanceof Error ? err.message : 'Could not follow the page', true);
            }
        });
        section.append(follow);
    }

    const tools = element('div', 'feed-tools-actions');
    const importBtn = element('button', 'btn', 'Import file');
    const file = element('input');
    file.type = 'file';
    file.accept = '.opml,.xml,.json,.txt,text/xml,application/json,text/plain';
    file.hidden = true;
    file.addEventListener('change', async () => {
        const chosen = file.files?.[0];
        if (!chosen) return;
        try {
            const text = await chosen.text();
            const archiveFile = isArchiveFile(chosen.name);
            const archive = archiveFile ? parseArchive(text) : null;
            if (archiveFile && !archive) throw new Error('Invalid Times Up archive or unsupported version.');
            if (archive) {
                const result = await importArchive(archive, {
                    addFolder: (title: string) => libraryApi.addFolder(title),
                    addFeed,
                    setFeedFolders: setFeedFolderMembership,
                    createSavedSearch,
                    setSavedSearchAlert,
                    saveMuteRules,
                    importInterestReport: (report) => interestsApi.importReport(report),
                    starArticles: async (ids) => {
                        await articlesApi.updateState(ids.map((id) => ({ id, starred: true })));
                    },
                    createBoard: (title: string) => boardsApi.create(title),
                    addToBoard: async (boardId, articleId) => {
                        await boardsApi.addEntry(boardId, articleId);
                    },
                    setBoardNote: async (boardId, articleId, note) => {
                        await boardsApi.setEntryNote(boardId, articleId, note);
                    },
                    applySettings: (settings) => {
                        applySyncedSettings(settings);
                    },
                });
                const skipped = result.skipped > 0 ? `, ${result.skipped} skipped` : '';
                host.status(
                    `Imported ${result.folders} folders, ${result.feeds} feeds, ${result.searches} searches, ${result.rules} mute rules${skipped}. Syncing.`,
                );
                await syncAllFeeds();
                await host.reload();
                host.status('Import complete');
                file.value = '';
                return;
            }
            const result = await importOpmlFile(text);
            const skipped = result.skippedFeeds > 0 ? ` (${result.skippedFeeds} skipped)` : '';
            host.status(`Imported ${result.subscribedFeeds} new subscriptions${skipped}. Syncing.`);
            await syncAllFeeds();
            await host.reload();
        } catch (err) {
            host.status(err instanceof Error ? err.message : 'Import failed', true);
        }
        file.value = '';
    });
    importBtn.addEventListener('click', () => file.click());
    const fmt = document.createElement('select');
    fmt.className = 'btn';
    fmt.setAttribute('aria-label', 'Export format');
    for (const [value, label] of [
        ['json', 'JSON archive'],
        ['text', 'Text archive'],
        ['opml', 'OPML'],
    ] as const) {
        const opt = document.createElement('option');
        opt.value = value;
        opt.textContent = label;
        fmt.appendChild(opt);
    }
    const exportBtn = element('button', 'btn', 'Export');
    exportBtn.addEventListener('click', async () => {
        try {
            const format = fmt.value;
            let body = '';
            let name = 'times-up-export.opml';
            let type = 'text/xml';
            if (format === 'opml') {
                body = await exportOpmlFile();
            } else {
                const [lib, interestReport, boards, starred] = await Promise.all([
                    fetchLibrary(),
                    interestsApi.report(),
                    boardsApi.list(),
                    fetchAllStarredArticles(),
                ]);
                const boardArchives = await Promise.all(
                    boards.map(async (b) => {
                        const entries = await boardsApi.entries(b.id);
                        return {
                            id: b.id,
                            title: b.title,
                            createdAt: b.createdAt,
                            sortOrder: b.sortOrder,
                            entries: entries.map((e) => ({
                                articleId: e.articleId,
                                feedId: e.feedId,
                                feedTitle: e.feedTitle,
                                title: e.title,
                                link: e.link,
                                author: e.author,
                                summary: e.summary,
                                publishedAt: e.published,
                                note: e.note,
                                addedAt: e.addedAt,
                                sortOrder: e.sortOrder,
                            })),
                        };
                    }),
                );
                const archive = buildArchive(
                    lib.folders,
                    lib.feeds,
                    lib.savedSearches,
                    loadMuteRules(),
                    new Date(),
                    interestReport,
                    { starredArticles: starred, boards: boardArchives, settings: collectSyncedSettings() },
                );
                if (format === 'text') {
                    body = archiveToText(archive);
                    name = 'times-up-export.txt';
                    type = 'text/plain';
                } else {
                    body = JSON.stringify(archive, null, 2);
                    name = 'times-up-export.json';
                    type = 'application/json';
                }
            }
            const blob = new Blob([body], { type });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = name;
            a.click();
            URL.revokeObjectURL(a.href);
            host.status(`Exported ${name}`);
        } catch {
            host.status('Export failed', true);
        }
    });
    tools.append(importBtn, fmt, exportBtn, file);
    section.append(tools);

    const starter = element('div', 'feed-bundles');
    starter.append(element('h4', undefined, 'Starter packs'));
    starter.append(element('p', 'intro', 'Curated bundles you can preview and import. No tracking, no ratings.'));
    const loadBundles = element('button', 'btn', bundles.length ? 'Refresh packs' : 'Browse packs');
    loadBundles.addEventListener('click', async () => {
        bundlesStatus = 'Loading packs…';
        await host.reload();
        try {
            bundles = await bundlesApi.list();
            bundlesStatus = bundles.length ? '' : 'No packs available.';
        } catch (err) {
            bundlesStatus = err instanceof Error ? err.message : 'Could not load packs';
        }
        await host.reload();
    });
    starter.append(loadBundles);
    if (bundlesStatus) starter.append(element('p', 'status', bundlesStatus));
    for (const bundle of bundles) {
        const card = element('div', 'bundle-card');
        card.append(element('p', 'bundle-title', bundle.title));
        card.append(
            element('p', 'bundle-meta', `${bundle.topic} · ${bundle.feedCount} feeds · updated ${bundle.updatedAt}`),
        );
        card.append(element('p', 'bundle-desc', bundle.description));
        card.append(element('p', 'bundle-notes', `Update notes: ${bundle.updateNotes}`));
        const list = element('ul', 'bundle-feeds');
        for (const feed of bundle.feeds.slice(0, MAX_BUNDLE_FEEDS_SHOWN)) {
            const li = element('li');
            li.textContent = feed.htmlUrl ? `${feed.title} — ${feed.htmlUrl}` : feed.title;
            list.append(li);
        }
        card.append(list);
        const importBtn = element('button', 'btn primary', 'Import pack');
        importBtn.addEventListener('click', async () => {
            importBtn.disabled = true;
            try {
                const result = await bundlesApi.install(bundle.id);
                host.status(
                    `Imported ${bundle.title}: ${result.addedFeeds} added, ${result.subscribedFeeds} subscribed.`,
                );
                await syncAllFeeds();
                await host.reload();
            } catch (err) {
                host.status(err instanceof Error ? err.message : 'Could not import pack', true);
            } finally {
                importBtn.disabled = false;
            }
        });
        card.append(importBtn);
        starter.append(card);
    }
    section.append(starter);
    const dupes = element('div', 'feed-dupes');
    dupes.append(element('h4', undefined, 'Duplicate subscriptions'));
    const findDupes = element('button', 'btn', 'Find duplicates');
    findDupes.addEventListener('click', async () => {
        dupStatus = 'Scanning...';
        await host.reload();
        try {
            const result = await feedsApi.duplicates();
            dupGroups = result.groups;
            dupStatus = dupGroups.length
                ? `Found ${dupGroups.length} duplicate group${dupGroups.length === 1 ? '' : 's'}.`
                : 'No duplicate subscriptions found.';
        } catch (err) {
            dupStatus = err instanceof Error ? err.message : 'Could not scan for duplicates';
        }
        await host.reload();
    });
    dupes.append(findDupes);
    if (dupStatus) dupes.append(element('p', 'status', dupStatus));
    for (const group of dupGroups) {
        const card = element('div', 'dupe-group');
        card.append(element('p', 'dupe-reason', `${group.reason}: ${group.normalizedUrl}`));
        let survivorId = group.feeds[0]?.id ?? '';
        for (const feed of group.feeds) {
            const row = element('label', 'dupe-row');
            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = `dupe-${group.normalizedUrl}`;
            radio.checked = feed.id === survivorId;
            radio.addEventListener('change', () => {
                if (radio.checked) survivorId = feed.id;
            });
            const text = element('span', undefined, `${feed.title} — ${feed.xmlUrl}`);
            row.append(radio, text);
            card.append(row);
        }
        const mergeBtn = element('button', 'btn', 'Merge into selected');
        mergeBtn.addEventListener('click', async () => {
            const duplicateIds = group.feeds.map((f) => f.id).filter((id) => id !== survivorId);
            if (duplicateIds.length === 0) return;
            try {
                await feedsApi.merge(survivorId, duplicateIds);
                dupGroups = dupGroups.filter((g) => g.normalizedUrl !== group.normalizedUrl);
                dupStatus = 'Merged duplicates.';
                await host.reload();
            } catch (err) {
                dupStatus = err instanceof Error ? err.message : 'Merge failed';
                await host.reload();
            }
        });
        card.append(mergeBtn);
        dupes.append(card);
    }
    section.append(dupes);
    return section;
}
