import { getScopedItem, setScopedItem } from '../account-scope';
import { scheduleSettingsPush } from '../alerts/settings-push';

/**
 * Reading depth for the article panel: how much assembled material to show
 * around the article. Skim = top key line + summary, body collapsed;
 * standard = all key lines + body; deep = standard plus the companion's
 * cited library context opened. Stored as one synced settings value:
 * a global default plus remembered per-folder defaults.
 */
export type ReadingDepth = 'skim' | 'standard' | 'deep';

export const READING_DEPTHS: readonly ReadingDepth[] = ['skim', 'standard', 'deep'];
export const DEFAULT_READING_DEPTH: ReadingDepth = 'standard';

export interface ReadingDepthSettings {
    default: ReadingDepth;
    folders: Record<string, ReadingDepth>;
}

const STORAGE_KEY = 'times-up:reading-depth';
export const READING_DEPTH_KEY = STORAGE_KEY;

export function isReadingDepth(value: unknown): value is ReadingDepth {
    return value === 'skim' || value === 'standard' || value === 'deep';
}

export function defaultReadingDepthSettings(): ReadingDepthSettings {
    return { default: DEFAULT_READING_DEPTH, folders: {} };
}

/** Coerce an untrusted synced/stored value to valid settings; garbage becomes defaults. */
export function parseReadingDepthSettings(value: unknown): ReadingDepthSettings {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return defaultReadingDepthSettings();
    const record = value as Record<string, unknown>;
    const folders: Record<string, ReadingDepth> = {};
    const rawFolders = record['folders'];
    if (typeof rawFolders === 'object' && rawFolders !== null && !Array.isArray(rawFolders)) {
        for (const [folderId, depth] of Object.entries(rawFolders as Record<string, unknown>)) {
            if (isReadingDepth(depth)) folders[folderId] = depth;
        }
    }
    return {
        default: isReadingDepth(record['default']) ? record['default'] : DEFAULT_READING_DEPTH,
        folders,
    };
}

export function loadReadingDepthSettings(): ReadingDepthSettings {
    try {
        const raw = getScopedItem(STORAGE_KEY);
        if (!raw) return defaultReadingDepthSettings();
        return parseReadingDepthSettings(JSON.parse(raw) as unknown);
    } catch {
        return defaultReadingDepthSettings();
    }
}

export function saveReadingDepthSettings(settings: ReadingDepthSettings): void {
    try {
        setScopedItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // storage unavailable; settings just won't persist
    }
    scheduleSettingsPush();
}

export function readingDepthFor(settings: ReadingDepthSettings, folderId: string | null | undefined): ReadingDepth {
    if (folderId && settings.folders[folderId]) return settings.folders[folderId];
    return settings.default;
}

/** New settings with `depth` remembered for the folder (or as global default when folderless). Pure. */
export function withReadingDepth(
    settings: ReadingDepthSettings,
    folderId: string | null | undefined,
    depth: ReadingDepth,
): ReadingDepthSettings {
    if (folderId) return { default: settings.default, folders: { ...settings.folders, [folderId]: depth } };
    return { default: depth, folders: { ...settings.folders } };
}
