import {
    saveReadingDepthSettings,
    withReadingDepth,
    type ReadingDepth,
    type ReadingDepthSettings,
} from '../../../services/content/reading-depth';
import { refreshCompanionAction } from '../chrome/article-view-actions';
import type { Article, AskResult } from '../../../packages/core/types';
import { libraryApi } from '../../../services/api';

/** Host state the reading-depth actions read and update on the component. */
export interface ReadingDepthHost {
    article: Article | null;
    isConnected: boolean;
    readingDepth: ReadingDepth;
    readingDepthSession: ReadingDepth | null;
    readingDepthSettings: ReadingDepthSettings;
    feedFolderById: Map<string, string | null>;
    companionOpen: boolean;
    companionLoading: boolean;
    companionResults: AskResult[] | null;
    paint(): void;
}
function folderIdOf(host: ReadingDepthHost): string | null {
    const article = host.article;
    if (!article) return null;
    return host.feedFolderById.get(article.feedId) ?? null;
}

function openDeepCompanionIfNeeded(host: ReadingDepthHost): void {
    if (host.readingDepth !== 'deep') return;
    host.companionOpen = true;
    host.paint();
    if (host.companionResults === null && !host.companionLoading) void refreshCompanionAction(host as never);
}

/** Load feed -> folder ids so per-folder reading-depth defaults can resolve. */
export async function loadFeedFoldersAction(host: ReadingDepthHost): Promise<void> {
    try {
        const { feeds } = await libraryApi.feeds();
        if (!host.isConnected) return;
        host.feedFolderById = new Map(feeds.map((feed) => [feed.id, feed.folderIds[0] ?? null] as const));
        host.paint();
        openDeepCompanionIfNeeded(host);
    } catch {
        // Folder defaults fall back to the global depth until feeds load.
    }
}

/** Segmented depth change: session override plus remembered folder default. Deep opens the companion. */
export function onReadingDepthChangeAction(host: ReadingDepthHost, depth: ReadingDepth): void {
    host.readingDepthSession = depth;
    host.readingDepthSettings = withReadingDepth(host.readingDepthSettings, folderIdOf(host), depth);
    saveReadingDepthSettings(host.readingDepthSettings);
    if (depth === 'deep') host.companionOpen = true;
    host.paint();
    openDeepCompanionIfNeeded(host);
}

/** Skim's Show-full affordance: session-only step up to standard, folder default untouched. */
export function onShowFullBodyAction(host: ReadingDepthHost): void {
    host.readingDepthSession = 'standard';
    host.paint();
}
