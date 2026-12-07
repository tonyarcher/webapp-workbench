import type {
    Edition,
    EditionExcerpt,
    EditionMeta,
    EditionSection,
    EditionStatus,
    EditionTierSection,
    EditionTiers,
} from '../../../packages/core/types';
import { AuthError, authedFetch, errorMessage } from '../api-client';

const NOT_FOUND_STATUS = 404;
const UNAUTHORIZED_STATUS = 401;
const TOO_MANY_REQUESTS_STATUS = 429;

const EDITION_STATUSES: readonly string[] = ['ready', 'building', 'failed'];

function editionStatusOf(value: unknown): EditionStatus {
    return typeof value === 'string' && EDITION_STATUSES.includes(value) ? (value as EditionStatus) : 'failed';
}

function stringArrayOf(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/**
 * Shape guard for server edition JSON. Missing sections become [], unknown
 * statuses become 'failed', so a half-formed payload renders an empty paper
 * instead of crashing the view.
 */
export function normalizeEditionJson(json: unknown): Edition {
    const o = (json ?? {}) as Record<string, unknown>;
    const rawSections = Array.isArray(o['sections']) ? o['sections'] : [];
    const tiers = normalizeEditionTiers(o['tiers']);
    return {
        id: typeof o['id'] === 'string' ? o['id'] : '',
        generatedAt: typeof o['generatedAt'] === 'number' ? o['generatedAt'] : 0,
        windowHours: typeof o['windowHours'] === 'number' ? o['windowHours'] : 0,
        status: editionStatusOf(o['status']),
        ...(typeof o['model'] === 'string' ? { model: o['model'] } : {}),
        ...(typeof o['opinion'] === 'string' ? { opinion: o['opinion'] } : {}),
        sections: rawSections.map(normalizeSectionJson),
        ...(tiers ? { tiers } : {}),
    };
}

function sectionScores(scores: Record<string, unknown> | undefined): EditionSection['scores'] {
    const worthy = scores?.['worthy'];
    const interest = scores?.['interest'];
    if (typeof worthy !== 'number' || typeof interest !== 'number') return undefined;
    const newness = scores?.['newness'];
    const popularity = scores?.['popularity'];
    return {
        worthy,
        interest,
        ...(typeof newness === 'number' ? { newness } : {}),
        ...(typeof popularity === 'number' ? { popularity } : {}),
    };
}

function sectionTextFields(o: Record<string, unknown>): Pick<EditionSection, 'topic' | 'summary' | 'opinion'> {
    return {
        ...(typeof o['topic'] === 'string' ? { topic: o['topic'] } : {}),
        ...(typeof o['summary'] === 'string' ? { summary: o['summary'] } : {}),
        ...(typeof o['opinion'] === 'string' ? { opinion: o['opinion'] } : {}),
    };
}

function excerptArrayOf(value: unknown): EditionExcerpt[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
        const o = item as Record<string, unknown>;
        const articleId = o['articleId'];
        const text = o['text'];
        if (typeof articleId !== 'string' || typeof text !== 'string' || !articleId || !text) return [];
        return [
            {
                articleId,
                text,
                title: typeof o['title'] === 'string' && o['title'] ? o['title'] : articleId,
                ...(typeof o['score'] === 'number' && Number.isFinite(o['score']) ? { score: o['score'] } : {}),
            },
        ];
    });
}

function normalizeSectionJson(json: unknown): EditionSection {
    const o = (json ?? {}) as Record<string, unknown>;
    const scores = sectionScores(o['scores'] as Record<string, unknown> | undefined);
    return {
        id: typeof o['id'] === 'string' ? o['id'] : '',
        ...sectionTextFields(o),
        title: typeof o['title'] === 'string' ? o['title'] : '(untitled)',
        articleIds: stringArrayOf(o['articleIds']),
        excerpts: excerptArrayOf(o['excerpts']),
        ...(scores ? { scores } : {}),
        ...(typeof o['verified'] === 'boolean' ? { verified: o['verified'] } : {}),
        ...(o['delta'] === 'new' || o['delta'] === 'steady' ? { delta: o['delta'] as 'new' | 'steady' } : {}),
    };
}

function tierSectionArrayOf(value: unknown): EditionTierSection[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
        const o = (item ?? {}) as Record<string, unknown>;
        const id = o['id'];
        if (typeof id !== 'string' || !id) return [];
        return [
            {
                id,
                title: typeof o['title'] === 'string' ? o['title'] : '(untitled)',
                ...(typeof o['topic'] === 'string' ? { topic: o['topic'] } : {}),
                ...(o['delta'] === 'new' || o['delta'] === 'steady' ? { delta: o['delta'] as 'new' | 'steady' } : {}),
                items: excerptArrayOf(o['items']),
            },
        ];
    });
}

/** K1 server-built tiers; missing or malformed tiers fall back to client `buildBriefTiers`. */
export function normalizeEditionTiers(value: unknown): EditionTiers | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const o = value as Record<string, unknown>;
    const tiers = {
        minute: tierSectionArrayOf(o['minute']),
        five: tierSectionArrayOf(o['five']),
        deep: tierSectionArrayOf(o['deep']),
    };
    if (!tiers.minute.length && !tiers.five.length && !tiers.deep.length) return undefined;
    return tiers;
}

export function normalizeEditionMeta(json: unknown): EditionMeta {
    const o = (json ?? {}) as Record<string, unknown>;
    return {
        id: typeof o['id'] === 'string' ? o['id'] : '',
        generatedAt: typeof o['generatedAt'] === 'number' ? o['generatedAt'] : 0,
        windowHours: typeof o['windowHours'] === 'number' ? o['windowHours'] : 0,
        status: editionStatusOf(o['status']),
    };
}

/** Latest generated edition, or null when none exists yet (404). */
export async function fetchLatestEdition(): Promise<Edition | null> {
    try {
        return normalizeEditionJson(await apiFetchWithStatus('/editions/latest'));
    } catch (err) {
        if (err instanceof ApiError && err.status === NOT_FOUND_STATUS) return null;
        throw err;
    }
}

/** One edition by id (used by the history switcher). */
export async function fetchEdition(id: string): Promise<Edition> {
    return normalizeEditionJson(await apiFetchWithStatus(`/editions/${encodeURIComponent(id)}`));
}

/** Recent edition metadata, newest first. */
export async function fetchEditions(limit = 10): Promise<EditionMeta[]> {
    const json = (await apiFetchWithStatus(`/editions?limit=${limit}`)) as { editions?: unknown } | unknown[];
    const list = Array.isArray(json) ? json : json.editions;
    if (!Array.isArray(list)) return [];
    return list.map(normalizeEditionMeta);
}

/** apiFetch twin that preserves the HTTP status so callers can map 404/429. */
export class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
    }
}

/** Thrown by buildEdition when the server answers 429 (build quota spent). */
export class QuotaError extends Error {
    constructor(message = 'Edition build quota reached — try again later.') {
        super(message);
        this.name = 'QuotaError';
    }
}

export async function apiFetchWithStatus(path: string, init?: RequestInit): Promise<unknown> {
    const res = await authedFetch(path, init);
    if (res.status === UNAUTHORIZED_STATUS) {
        window.dispatchEvent(new CustomEvent('times-up-auth-required'));
        throw new AuthError();
    }
    if (!res.ok) throw new ApiError(res.status, await errorMessage(res));
    return res.json() as Promise<unknown>;
}

/** Queue a build over the last windowHours of articles. 429 → QuotaError. */
export async function buildEdition(windowHours: number, sectionCount: number): Promise<{ id: string; status: string }> {
    try {
        const json = (await apiFetchWithStatus(
            `/editions/build?windowHours=${windowHours}&sectionCount=${sectionCount}`,
            {
                method: 'POST',
            },
        )) as { id?: unknown; status?: unknown };
        return {
            id: typeof json.id === 'string' ? json.id : '',
            status: typeof json.status === 'string' ? json.status : 'building',
        };
    } catch (err) {
        if (err instanceof ApiError && err.status === TOO_MANY_REQUESTS_STATUS) throw new QuotaError();
        throw err;
    }
}
