import { safeUrl } from 'vertical-scroll-component';

export interface OEmbedInfo {
    author?: string;
    authorName?: string;
    title?: string;
    pageUrl?: string;
    thumbnailUrl?: string;
    /** Posted date (`YYYY-MM-DD`) from the source's create time, when present. */
    postedDate?: string;
}

/**
 * TikTok's oEmbed endpoint accepts a dummy `/@x/video/{id}` cite and now
 * returns only the iframe html: `author_unique_id`, `author_name`, `title`,
 * and `thumbnail_url` are gone, so a null result is the common case. The
 * player's items API carried them but now answers an empty 200, so the
 * gateway proxies the watch page under the app's base path (`meta/<id>`)
 * and the client reads the same fields out of its rehydration JSON.
 */
const OEMBED_TIMEOUT_MS = 8_000;
const MS_PER_SECOND = 1_000;
/** Latest plausible TikTok create time (2100-01-01 UTC); larger values are not seconds. */
const MAX_PLAUSIBLE_SECONDS = 4_102_444_800;

function combinedSignal(signal: AbortSignal | undefined): AbortSignal {
    const timeout = AbortSignal.timeout(OEMBED_TIMEOUT_MS);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function asRecord(value: unknown): Record<string, unknown> | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
}

function extractString(data: Record<string, unknown>, key: string): string | undefined {
    const v = data[key];
    return typeof v === 'string' && v ? v : undefined;
}

function safeString(raw: unknown): string | undefined {
    return typeof raw === 'string' ? (safeUrl(raw) ?? undefined) : undefined;
}

/** Posted date (`createTime` / `create_time`, unix seconds) as `YYYY-MM-DD` (UTC). */
function postedDate(raw: unknown): string | undefined {
    const seconds = typeof raw === 'string' || typeof raw === 'number' ? Number(raw) : Number.NaN;
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_PLAUSIBLE_SECONDS) return undefined;
    const parsed = new Date(seconds * MS_PER_SECOND);
    if (!Number.isFinite(parsed.getTime())) return undefined;
    const date = parsed.toISOString().slice(0, 10);
    return date;
}

function firstUrl(cover: Record<string, unknown> | null): string | undefined {
    const list = cover?.['url_list'];
    if (!Array.isArray(list)) return undefined;
    for (const entry of list) {
        const url = safeString(entry);
        if (url) return url;
    }
    return undefined;
}

/** Drops empty fields so a payload with nothing usable becomes null. */
function collectInfo(fields: ReadonlyArray<readonly [keyof OEmbedInfo, string | undefined]>): OEmbedInfo | null {
    const info: OEmbedInfo = {};
    for (const [key, value] of fields) {
        if (value) info[key] = value;
    }
    return Object.keys(info).length > 0 ? info : null;
}

function pageUrlFor(id: string, author: string | undefined): string | undefined {
    return author ? `https://www.tiktok.com/@${author}/video/${id}` : undefined;
}

function buildInfo(id: string, data: Record<string, unknown>): OEmbedInfo | null {
    const author = extractString(data, 'author_unique_id');
    return collectInfo([
        ['author', author],
        ['authorName', extractString(data, 'author_name')],
        ['title', extractString(data, 'title')],
        ['pageUrl', pageUrlFor(id, author)],
        ['thumbnailUrl', safeString(data['thumbnail_url'])],
    ]);
}

/** The player items payload (`author_info`, `desc`, `video_info.cover`). */
export function playerInfoFromPayload(id: string, payload: unknown): OEmbedInfo | null {
    const record = asRecord(payload);
    const items = record?.['items'];
    const item = Array.isArray(items) ? asRecord(items[0]) : null;
    if (!item) return null;
    const authorInfo = asRecord(item['author_info']);
    const video = asRecord(item['video_info']);
    const cover = asRecord(video?.['origin_cover']) ?? asRecord(video?.['cover']);
    const author = authorInfo ? extractString(authorInfo, 'unique_id') : undefined;
    return collectInfo([
        ['author', author],
        ['authorName', authorInfo ? extractString(authorInfo, 'nickname') : undefined],
        ['title', extractString(item, 'desc')],
        ['pageUrl', pageUrlFor(id, author)],
        ['thumbnailUrl', firstUrl(cover)],
        ['postedDate', postedDate(item['create_time'] ?? item['createTime'])],
    ]);
}

/**
 * Only the clip being watched may be probed. A lookahead window used to
 * prefetch neighbors and hammered TikTok when the rail jumped or paged.
 */
export function watchedOEmbedIndex(activeIndex: number, length: number): number | null {
    if (activeIndex < 0 || activeIndex >= length) return null;
    return activeIndex;
}

const REHYDRATION_MARKER = '__UNIVERSAL_DATA_FOR_REHYDRATION__';

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return null;
    }
}

/**
 * The watch page's rehydration JSON (`webapp.video-detail.itemInfo.itemStruct`):
 * `author.uniqueId` / `nickname`, `desc`, and `video.originCover` / `cover`.
 * A dummy `/@x/video/{id}` cite still resolves to the real clip.
 */
export function videoDetailInfoFromPage(id: string, html: string): OEmbedInfo | null {
    const marker = html.indexOf(REHYDRATION_MARKER);
    if (marker < 0) return null;
    const jsonStart = html.indexOf('{', marker);
    const scriptEnd = jsonStart >= 0 ? html.indexOf('</script>', jsonStart) : -1;
    if (jsonStart < 0 || scriptEnd < 0) return null;
    const payload = asRecord(parseJson(html.slice(jsonStart, scriptEnd).trim()));
    const scope = asRecord(payload?.['__DEFAULT_SCOPE__']);
    const detail = asRecord(scope?.['webapp.video-detail']);
    const itemInfo = asRecord(detail?.['itemInfo']);
    const itemStruct = asRecord(itemInfo?.['itemStruct']);
    if (!itemStruct) return null;
    const authorInfo = asRecord(itemStruct['author']);
    const video = asRecord(itemStruct['video']);
    const author = authorInfo ? extractString(authorInfo, 'uniqueId') : undefined;
    const originCover = video ? safeString(video['originCover']) : undefined;
    const cover = originCover ?? (video ? safeString(video['cover']) : undefined);
    const info = collectInfo([
        ['author', author],
        ['authorName', authorInfo ? extractString(authorInfo, 'nickname') : undefined],
        ['title', extractString(itemStruct, 'desc')],
        ['pageUrl', pageUrlFor(id, author)],
        ['thumbnailUrl', cover],
        ['postedDate', postedDate(itemStruct['createTime'])],
    ]);
    return info;
}

async function fetchText(url: string, signal: AbortSignal | undefined): Promise<string | null> {
    const response = await fetch(url, {
        signal: combinedSignal(signal),
        headers: { Accept: 'text/html,application/json' },
    });
    if (!response.ok) return null;
    return response.text();
}

async function fetchJson(url: string, signal: AbortSignal | undefined): Promise<Record<string, unknown> | null> {
    const text = await fetchText(url, signal);
    return text ? asRecord(parseJson(text)) : null;
}

export async function resolveTiktokMeta(id: string, signal?: AbortSignal): Promise<OEmbedInfo | null> {
    const text = await fetchText(`meta/${id}`, signal);
    if (!text) return null;
    const pageInfo = videoDetailInfoFromPage(id, text);
    if (pageInfo) return pageInfo;
    return playerInfoFromPayload(id, parseJson(text.trim()));
}

async function oembedInfo(id: string, signal: AbortSignal | undefined): Promise<OEmbedInfo | null> {
    try {
        const data = await fetchJson(
            `https://www.tiktok.com/oembed?url=${encodeURIComponent(`https://www.tiktok.com/@x/video/${id}`)}`,
            signal,
        );
        return data ? buildInfo(id, data) : null;
    } catch (err) {
        if (signal?.aborted) throw err;
        return null;
    }
}

export async function resolveTiktokOEmbed(id: string, signal?: AbortSignal): Promise<OEmbedInfo | null> {
    const info = await oembedInfo(id, signal);
    if (info?.postedDate) return info;
    let meta: OEmbedInfo | null = null;
    try {
        meta = await resolveTiktokMeta(id, signal);
    } catch (err) {
        if (signal?.aborted) throw err;
        return info;
    }
    if (!meta) return info;
    if (!info) return meta;
    const merged: OEmbedInfo = { ...meta, ...info };
    return merged;
}
