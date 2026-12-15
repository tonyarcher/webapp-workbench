// B5 snooze. A snoozed row disappears from normal lists until its local wake
// time, then reappears on the next refresh. Only an id and timestamp are stored.

import type { Article } from '../../packages/core/types';
import { getScopedItem, setScopedItem } from '../account-scope';
import { currentAccountId } from '../auth';

const TONIGHT_HOUR = 20;
const MORNING_HOUR = 9;
const SATURDAY = 6;
const DAYS_PER_WEEK = 7;

const KEY = 'times-up:snoozed';
export type SnoozeWindow = 'tonight' | 'tomorrow' | 'weekend';

export interface SnoozeEntry {
    id: string;
    until: number;
}

let runtimeEntries: SnoozeEntry[] | null = null;
let runtimeAccountId: string | null = null;

function activeAccountId(): string | null {
    try {
        return currentAccountId();
    } catch {
        return null;
    }
}

export function parseSnoozeEntries(raw: string | null): SnoozeEntry[] {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (entry): entry is SnoozeEntry =>
                !!entry &&
                typeof entry === 'object' &&
                typeof (entry as SnoozeEntry).id === 'string' &&
                typeof (entry as SnoozeEntry).until === 'number',
        );
    } catch {
        return [];
    }
}

export function loadSnoozed(storage?: Storage | null): SnoozeEntry[] {
    if (storage !== undefined) {
        try {
            return parseSnoozeEntries(storage?.getItem(KEY) ?? null);
        } catch {
            return [];
        }
    }
    try {
        const raw = getScopedItem(KEY);
        if (raw === null) {
            // Storage unavailable (or nothing saved): the in-memory copies
            // are only valid for the account that saved them.
            return runtimeAccountId === activeAccountId() ? (runtimeEntries ?? []) : [];
        }
        const entries = parseSnoozeEntries(raw);
        runtimeEntries = entries;
        runtimeAccountId = activeAccountId();
        return entries;
    } catch {
        return runtimeAccountId === activeAccountId() ? (runtimeEntries ?? []) : [];
    }
}

export function saveSnoozed(entries: SnoozeEntry[], storage?: Storage | null): void {
    if (storage === undefined) {
        runtimeEntries = entries;
        runtimeAccountId = activeAccountId();
    }
    try {
        if (storage === undefined) setScopedItem(KEY, JSON.stringify(entries));
        else storage?.setItem(KEY, JSON.stringify(entries));
    } catch {
        // The current page still keeps the in-memory action result.
    }
}

export function snoozeArticle(article: Article, until: number, storage?: Storage | null): SnoozeEntry[] {
    const entries = [...loadSnoozed(storage).filter((entry) => entry.id !== article.id), { id: article.id, until }];
    saveSnoozed(entries, storage);
    return entries;
}

export function removeSnoozed(articleId: string, storage?: Storage | null): SnoozeEntry[] {
    const entries = loadSnoozed(storage).filter((entry) => entry.id !== articleId);
    saveSnoozed(entries, storage);
    return entries;
}

export function activeSnoozedIds(entries: SnoozeEntry[], now = Date.now()): Set<string> {
    return new Set(entries.filter((entry) => entry.until > now).map((entry) => entry.id));
}

function at(now: Date, dayOffset: number, hour: number): number {
    const next = new Date(now);
    next.setDate(next.getDate() + dayOffset);
    next.setHours(hour, 0, 0, 0);
    return next.getTime();
}

export function snoozeUntil(window: SnoozeWindow, now = new Date()): number {
    if (window === 'tonight') return at(now, now.getHours() >= TONIGHT_HOUR ? 1 : 0, TONIGHT_HOUR);
    if (window === 'tomorrow') return at(now, 1, MORNING_HOUR);
    const daysUntilSaturday = (SATURDAY - now.getDay() + DAYS_PER_WEEK) % DAYS_PER_WEEK || DAYS_PER_WEEK;
    return at(now, daysUntilSaturday, MORNING_HOUR);
}
