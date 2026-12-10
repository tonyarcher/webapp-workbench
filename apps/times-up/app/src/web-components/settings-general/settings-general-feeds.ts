import {
    addFeed,
    createSavedSearch,
    exportOpmlFile,
    importOpmlFile,
    setFeedFolderMembership,
    setSavedSearchAlert,
    syncAllFeeds,
} from '../../packages/data/mutations';
import { describeInterestImport, parseInterestReport } from '../../services/interests/interest-report';
import { normalizeMastodonHost, type ShareTarget } from '../../services/export/share';
import { fetchLibrary, invalidateArticles, invalidateLibrary } from '../../packages/data/query';
import { navigate } from '../../packages/core/router';
import {
    ALL_SHARE_TARGETS,
    loadShareTargets,
    saveMastodonHost,
    saveShareTargets,
} from '../../services/export/share-settings';
import { buildMigratePayload, readIdbForMigration } from '../../services/export/migrate-export';
import { applySyncedSettings, collectSyncedSettings } from '../../services/syncing/settings-sync';
import { archiveToText, buildArchive, parseArchive } from '../../services/export/portable-export';
import { formatImportReport, importArchive, isArchiveFile } from '../../services/export/archive-import';
import { readingPageApi } from '../../services/api';
import { button, el, statusLine } from './settings-general-dom';
import type { SettingsGeneralSectionsHost } from './settings-general-sections';
import { loadMuteRules, saveMuteRules } from '../../services/filters/mute-rules';
import { libraryApi } from '../../services/api';
import { articlesApi } from '../../services/api';
import { migrateApi } from '../../services/api';
import { boardsApi } from '../../services/api';
import { interestsApi } from '../../services/api/system/api-interests';

const MAX_STARRED_PAGES = 20;
const KB_BYTES = 1024;

export type ExportFormat = 'json' | 'text' | 'opml';

const MIGRATE_SIZE_LIMIT = 1_800_000;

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

/** State the feed and sharing handlers need from the settings panel. */
export interface FeedsHost {
    mastodonDraft: string | null;
    importReportText: string;
    wk: WeeklyPicksUiState;
    adding: boolean;
    busy: boolean;
    migrating: boolean;
    status: string;
    statusError: boolean;
    shareStatus: string;
    shareStatusError: boolean;
    shareTargets: ShareTarget[];
    mastodonHost: string;
    shadowRoot: ShadowRoot | null;
    updateComplete: Promise<boolean>;
    clearMastodonDraft: () => void;
}

export function toggleShare(host: FeedsHost, target: ShareTarget, checked: boolean): void {
    const current = new Set(loadShareTargets());
    if (checked) current.add(target);
    else current.delete(target);
    const next = ALL_SHARE_TARGETS.filter((item) => current.has(item));
    saveShareTargets(next);
    host.shareTargets = next;
    window.dispatchEvent(new CustomEvent('share-settings-changed'));
}

/** Drop the in-progress Mastodon host edit. */
export function clearMastodonDraft(host: FeedsHost): void {
    host.mastodonDraft = null;
}

export async function submitMastodon(host: FeedsHost): Promise<void> {
    const input = host.shadowRoot?.querySelector<HTMLInputElement>('#mastodon-host');
    const clean = normalizeMastodonHost(input?.value.trim() ?? '');
    if (!clean) {
        host.shareStatus = 'Enter an instance domain, e.g. mastodon.social.';
        host.shareStatusError = true;
        return;
    }
    saveMastodonHost(clean);
    if (input) input.value = clean;
    host.mastodonHost = clean;
    host.clearMastodonDraft();
    host.shareStatus = `Sharing through ${clean}.`;
    host.shareStatusError = false;
    window.dispatchEvent(new CustomEvent('share-settings-changed'));
}

export function cancelAdd(host: FeedsHost): void {
    host.adding = false;
}

export function openAdd(host: FeedsHost): void {
    host.adding = true;
    host.status = '';
    host.statusError = false;
    void host.updateComplete.then(() => {
        host.shadowRoot?.querySelector<HTMLInputElement>('input[data-add-url]')?.focus();
    });
}

export function openImport(host: FeedsHost): void {
    host.shadowRoot?.querySelector<HTMLInputElement>('input[data-import]')?.click();
}

export function openMuteFilters(): void {
    navigate({ kind: 'settings', section: 'mute-filters' });
}

export async function submitAdd(host: FeedsHost): Promise<void> {
    const input = host.shadowRoot?.querySelector<HTMLInputElement>('input[data-add-url]');
    const url = input?.value.trim() ?? '';
    if (!url) return;
    host.busy = true;
    try {
        const feed = await addFeed(url);
        if (input) input.value = '';
        host.adding = false;
        navigate({ kind: 'feed', id: feed.id });
    } catch (err) {
        host.status = err instanceof Error ? err.message : 'Could not add feed';
        host.statusError = true;
    } finally {
        host.busy = false;
    }
}

export async function importFile(host: FeedsHost, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    host.busy = true;
    host.status = '';
    host.statusError = false;
    host.importReportText = '';
    try {
        const text = await file.text();
        const report = parseInterestReport(text);
        if (report) {
            const imported = await interestsApi.importReport(report);
            host.status = describeInterestImport(imported);
            host.statusError = false;
            return;
        }
        const archiveFile = isArchiveFile(file.name);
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
            const interests = result.interests > 0 ? `, ${result.interests} interests` : '';
            const conflicts =
                result.interestConflicts.length > 0
                    ? `, ${result.interestConflicts.length} local interest conflicts kept`
                    : '';
            host.status = `Imported ${result.folders} folders, ${result.feeds} feeds, ${result.searches} searches, ${result.rules} mute rules, ${result.starred} stars, ${result.boards} boards, ${result.settings} settings${interests}${conflicts}${skipped}. Syncing articles.`;
            host.importReportText = formatImportReport(result);
            await syncAllFeeds((done: number, total: number) => {
                host.status = `Syncing ${done + 1}/${total}.`;
            });
            host.status = 'Import complete';
            return;
        }
        const result = await importOpmlFile(text);
        const skipped = result.skippedFeeds > 0 ? ` (${result.skippedFeeds} skipped)` : '';
        host.status = `Imported ${result.subscribedFeeds} new subscriptions${skipped}. Syncing articles.`;
        await syncAllFeeds((done: number, total: number) => {
            host.status = `Syncing ${done + 1}/${total}.`;
        });
        host.status = 'Import complete';
    } catch (err) {
        host.status = err instanceof Error ? `Import failed: ${err.message}` : 'Import failed';
        host.statusError = true;
    } finally {
        host.busy = false;
        input.value = '';
    }
}

export async function exportFile(host: FeedsHost, format: ExportFormat = 'opml'): Promise<void> {
    host.busy = true;
    try {
        let body: string;
        let mime: string;
        let name: string;
        if (format === 'opml') {
            body = await exportOpmlFile();
            mime = 'text/xml';
            name = 'subscriptions.opml';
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
                {
                    starredArticles: starred,
                    boards: boardArchives,
                    settings: collectSyncedSettings(),
                },
            );
            body = format === 'json' ? JSON.stringify(archive, null, 2) : archiveToText(archive);
            mime = format === 'json' ? 'application/json' : 'text/plain';
            name = format === 'json' ? 'times-up-archive.json' : 'times-up-archive.txt';
        }
        const blob = new Blob([body], { type: mime });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = name;
        anchor.click();
        URL.revokeObjectURL(url);
        host.status = `Exported ${name}`;
        host.statusError = false;
    } catch (err) {
        host.status = err instanceof Error ? `Export failed: ${err.message}` : 'Export failed';
        host.statusError = true;
    } finally {
        host.busy = false;
    }
}

async function migrate(host: FeedsHost): Promise<void> {
    const { folders, feeds, articles, metaEntries } = await readIdbForMigration();
    if (!feeds.length && !folders.length) {
        host.status = 'No local data to migrate.';
        return;
    }
    const payload = buildMigratePayload(folders, feeds, articles, metaEntries);
    const json = JSON.stringify(payload);
    if (json.length > MIGRATE_SIZE_LIMIT)
        throw new Error(`Payload too large (${Math.round(json.length / KB_BYTES)} KB). Use OPML import instead.`);
    const result = await migrateApi.library(payload);
    host.status = `Migrated ${result.feedsAdded} feeds, ${result.foldersAdded} folders, ${result.statesQueued} states. Syncing.`;
    host.statusError = false;
    await invalidateLibrary();
    await invalidateArticles();
    await syncAllFeeds();
    host.status = 'Migration complete';
}

/** Weekly picks panel state: the public link token is only shown once. */
export interface WeeklyPicksUiState {
    busy: boolean;
    status: string;
    statusError: boolean;
    slug: string;
    path: string;
}

export function freshWeeklyPicksState(): WeeklyPicksUiState {
    const state: WeeklyPicksUiState = { busy: false, status: '', statusError: false, slug: '', path: '' };
    return state;
}

function wkFail(host: FeedsHost, message: string): void {
    host.wk.status = message;
    host.wk.statusError = true;
    host.wk = { ...host.wk };
}

/** Load current weekly-picks enablement and slug. */
export async function loadWeeklyPicks(host: FeedsHost): Promise<void> {
    host.wk = { ...host.wk, busy: true };
    try {
        const result = await readingPageApi.weeklyStatus();
        host.wk.slug = result.slug ?? host.wk.slug;
        host.wk.status = result.enabled ? 'Weekly picks are on.' : 'Weekly picks are off.';
        host.wk.statusError = false;
    } catch (err) {
        wkFail(host, err instanceof Error ? err.message : 'Could not load weekly picks');
    } finally {
        host.wk.busy = false;
        host.wk = { ...host.wk };
    }
}

async function runWeeklyAction(
    host: FeedsHost,
    action: () => Promise<{ path?: string | null | undefined }> | Promise<void>,
    done: string,
): Promise<void> {
    host.wk = { ...host.wk, busy: true };
    try {
        const result = await action();
        const path = result && typeof result === 'object' ? result.path : null;
        host.wk.path = path ?? '';
        host.wk.status = done;
        host.wk.statusError = false;
    } catch (err) {
        wkFail(host, err instanceof Error ? err.message : 'Weekly picks action failed');
    } finally {
        host.wk.busy = false;
        host.wk = { ...host.wk };
    }
}

/** Enable (or rename) the auto-built weekly page at the typed slug. */
export async function enableWeeklyPicks(host: FeedsHost): Promise<void> {
    const input = host.shadowRoot?.querySelector<HTMLInputElement>('input[data-wk-slug]');
    const slug = input?.value.trim() ?? host.wk.slug;
    await runWeeklyAction(
        host,
        async () => {
            const enabled = await readingPageApi.enableWeeklyPicks(slug);
            host.wk.slug = enabled.slug ?? slug;
            return enabled;
        },
        'Weekly picks on. Copy your public link below.',
    );
}

/** Revoke the public link and delete the page immediately. */
export async function disableWeeklyPicks(host: FeedsHost): Promise<void> {
    await runWeeklyAction(
        host,
        async () => readingPageApi.disableWeeklyPicks(),
        'Weekly picks off. The public link no longer works.',
    );
}

/** Rotate the public link token; the old link stops working. */
export async function regenerateWeeklyPicks(host: FeedsHost): Promise<void> {
    await runWeeklyAction(
        host,
        async () => {
            const rotated = await readingPageApi.regenerateWeeklyPicks();
            host.wk.slug = rotated.slug ?? host.wk.slug;
            return rotated;
        },
        'New public link issued. The old one no longer works.',
    );
}

/** Weekly picks controls: slug, enable/disable, and the one-time link. */
export function weeklyPicksForm(host: SettingsGeneralSectionsHost): HTMLElement {
    const wrap = el('div', 'weekly-picks-form');
    const label = el('p');
    label.textContent = 'A public page of your highlights, rebuilt every week. Anyone with the link can read it.';
    wrap.appendChild(label);
    const row = el('div');
    const input = el('input');
    input.type = 'text';
    input.placeholder = 'your-slug';
    input.value = host.wk.slug;
    input.setAttribute('data-wk-slug', '');
    input.setAttribute('aria-label', 'Weekly picks slug');
    row.appendChild(input);
    const actions: Array<[string, () => void]> = [
        ['Show link', () => void host.loadWeeklyPicks()],
        ['Enable', () => void host.enableWeeklyPicks()],
        ['New link', () => void host.regenerateWeeklyPicks()],
        ['Turn off', () => void host.disableWeeklyPicks()],
    ];
    for (const [text, action] of actions) {
        const btn = button('btn', text, action);
        btn.disabled = host.wk.busy;
        row.appendChild(btn);
    }
    wrap.appendChild(row);
    if (host.wk.path) {
        const path = el('code');
        path.textContent = host.wk.path;
        wrap.appendChild(path);
    }
    if (host.wk.status) wrap.appendChild(statusLine(host.wk.status, host.wk.statusError));
    return wrap;
}

export async function migrateLibraryData(host: FeedsHost): Promise<void> {
    host.migrating = true;
    host.status = '';
    host.statusError = false;
    try {
        await migrate(host);
    } catch (err) {
        host.status = err instanceof Error ? `Migration failed: ${err.message}` : 'Migration failed';
        host.statusError = true;
    } finally {
        host.migrating = false;
    }
}
