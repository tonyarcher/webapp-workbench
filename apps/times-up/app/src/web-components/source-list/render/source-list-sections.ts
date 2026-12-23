import { getScopedItem, setScopedItem } from '../../../services/account-scope';
import { scheduleSettingsPush } from '../../../services/alerts/settings-push';

/** Which sidebar groups render. Absent means visible, so new groups ship on. */
export const SIDEBAR_SECTIONS_KEY = 'times-up:sidebar-sections';

export type SidebarSectionKey = 'interesting' | 'beats' | 'folders' | 'saved-searches';

export interface SidebarSectionDefinition {
    key: SidebarSectionKey;
    label: string;
}

/** Catalog for the feed-list options menu; add a group here and it appears. */
export const SIDEBAR_SECTIONS: SidebarSectionDefinition[] = [
    { key: 'interesting', label: 'Interesting' },
    { key: 'beats', label: 'Beats' },
    { key: 'folders', label: 'Folders' },
    { key: 'saved-searches', label: 'Saved searches' },
];

export function loadSidebarSections(): Record<string, boolean> {
    try {
        const raw = getScopedItem(SIDEBAR_SECTIONS_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as unknown;
        if (typeof parsed !== 'object' || parsed === null) return {};
        const out: Record<string, boolean> = {};
        for (const [key, value] of Object.entries(parsed)) {
            if (typeof value === 'boolean') out[key] = value;
        }
        return out;
    } catch {
        return {};
    }
}

export function saveSidebarSections(next: Record<string, boolean>): void {
    try {
        setScopedItem(SIDEBAR_SECTIONS_KEY, JSON.stringify(next));
    } catch {
        // storage unavailable; the choice just won't persist
    }
    scheduleSettingsPush();
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('sidebar-sections-changed'));
}

/** Optional-row semantics: a missing entry is visible. */
export function sectionVisible(map: Record<string, boolean> | undefined, key: SidebarSectionKey): boolean {
    return map?.[key] !== false;
}

/** Rows for the feed-list options menu, in catalog order. */
export function sidebarSectionOptions(map: Record<string, boolean> | undefined) {
    return SIDEBAR_SECTIONS.map((section) => ({ ...section, visible: sectionVisible(map, section.key) }));
}
