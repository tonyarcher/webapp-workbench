/**
 * Display order for the sidebar's static views (All, Today, ...).
 * Same localStorage precedent as the Interesting rows in
 * interesting-settings: validated loads, silent saves, defaults on anything
 * unexpected. No API changes — the order never leaves the browser.
 *
 * Interesting ships last; every view — Interesting included — can be dragged
 * to any other position in the list.
 */

import { getScopedItem, setScopedItem } from './account-scope';
import { scheduleSettingsPush } from './alerts/settings-push';

/** Every static view key, in the shipped order. */
export const DEFAULT_VIEWS_ORDER: string[] = [
    'all',
    'today',
    'alerts',
    'frontpage',
    'brief',
    'focus',
    'saved',
    'listen',
    'backgrounder',
    'boards',
    'explore',
    'entities',
    'coverage',
    'ask',
    'notes',
    'interesting',
];

/** Views pinned in the top group, above Interesting. */
export const TOP_VIEW_KEYS: string[] = ['all', 'today'];

/** Views rendered after the folder tree; Notes is reference material, not a feed. */
export const BOTTOM_VIEW_KEYS: string[] = ['notes'];

export const VIEWS_ORDER_KEY = 'times-up:views-order';

function knownKeys(): Set<string> {
    return new Set(DEFAULT_VIEWS_ORDER);
}

/** Stored order, validated: unknown keys dropped, missing keys appended in shipped order. */
export function loadViewsOrder(): string[] {
    try {
        const raw = getScopedItem(VIEWS_ORDER_KEY);
        if (!raw) return [...DEFAULT_VIEWS_ORDER];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [...DEFAULT_VIEWS_ORDER];
        const known = knownKeys();
        const out: string[] = [];
        const seen = new Set<string>();
        for (const key of parsed) {
            if (typeof key !== 'string' || !known.has(key) || seen.has(key)) continue;
            seen.add(key);
            out.push(key);
        }
        for (const key of DEFAULT_VIEWS_ORDER) {
            if (!seen.has(key)) out.push(key);
        }
        return out;
    } catch {
        return [...DEFAULT_VIEWS_ORDER];
    }
}

export function saveViewsOrder(keys: string[]): void {
    try {
        const known = knownKeys();
        const out: string[] = [];
        const seen = new Set<string>();
        for (const key of keys) {
            if (typeof key !== 'string' || !known.has(key) || seen.has(key)) continue;
            seen.add(key);
            out.push(key);
        }
        for (const key of DEFAULT_VIEWS_ORDER) {
            if (!seen.has(key)) out.push(key);
        }
        setScopedItem(VIEWS_ORDER_KEY, JSON.stringify(out));
    } catch {
        // storage unavailable; order just won't persist
    }
    scheduleSettingsPush();
}

/** Top-group keys in stored order. */
export function topViewKeys(order: string[]): string[] {
    return order.filter((key) => TOP_VIEW_KEYS.includes(key));
}

/** Below-the-fold keys in stored order. */
export function restViewKeys(order: string[]): string[] {
    return order.filter((key) => !TOP_VIEW_KEYS.includes(key));
}

/** Which rendered group a view belongs to: All and Today pin above Interesting. */
export function viewGroup(key: string): 'top' | 'rest' {
    return TOP_VIEW_KEYS.includes(key) ? 'top' : 'rest';
}

/**
 * Move a dragged view within its own group. A target from the other group —
 * or no target, from a drop on empty nav space — lands the view at the end
 * of its own group, so a drop can never cross groups.
 */
export function moveViewKey(
    current: string[],
    draggedId: string,
    targetId: string | null,
    position: 'before' | 'after' | null = null,
): string[] {
    if (targetId === draggedId || !current.includes(draggedId)) return [...current];
    const ids = current.filter((id) => id !== draggedId);
    const at = targetId ? ids.indexOf(targetId) : -1;
    ids.splice(at < 0 ? ids.length : at + (position === 'after' ? 1 : 0), 0, draggedId);
    return ids;
}
