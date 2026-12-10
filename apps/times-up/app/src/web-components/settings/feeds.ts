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
import { loadMuteRules, saveMuteRules } from '../../services/filters/mute-rules';
import { libraryApi } from '../../services/api';
import { articlesApi } from '../../services/api';
import { migrateApi } from '../../services/api';
import { boardsApi } from '../../services/api';
import { interestsApi } from '../../services/api/system/api-interests';
import { NotificationsPanel } from './notifications';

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

/** Feed/import/export delegates, layered on the notifications subclass. */
export abstract class FeedsPanel extends NotificationsPanel {
    toggleShareTarget = (target: ShareTarget, checked: boolean): void => toggleShare(this, target, checked);

    submitMastodonHost = (): void => void submitMastodon(this);

    clearMastodonDraft = (): void => clearMastodonDraft(this);

    openAdd = (): void => openAdd(this);

    cancelAdd = (): void => cancelAdd(this);

    submitAdd = (): void => void submitAdd(this);

    openMuteFilters = (): void => openMuteFilters();

    onImportClick = (): void => openImport(this);

    onImportFile = (event: Event): void => void importFile(this, event);

    onExport = (): void => void exportFile(this, this.exportFormat);

    onExportFormat = (format: ExportFormat): void => {
        this.exportFormat = format;
    };

    onMigrate = (): void => void migrateLibraryData(this);
}
