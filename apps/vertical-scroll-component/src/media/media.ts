import type { ScrollItem } from '../types';
import { safeUrl } from '../util/url';
import { embedProviderForUrl } from '../embeds';
import { stripImageProxy } from '../embeds/util';

const END_EPSILON_SECONDS = 0.25;

export { stripImageProxy };

const TIKTOK_PHOTO_PATH_RE = /\/photo\/\d{6,32}(?:[/?#]|$)/i;

export function isTiktokPhotoUrl(url: string | null | undefined): boolean {
    if (!url) return false;
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        const isTiktokHost =
            host === 'tiktok.com' ||
            host.endsWith('.tiktok.com') ||
            host === 'tiktokv.com' ||
            host.endsWith('.tiktokv.com');
        return isTiktokHost && TIKTOK_PHOTO_PATH_RE.test(parsed.pathname);
    } catch {
        return false;
    }
}

export function shouldEmitTimeEnded(currentTime: number, duration: number): boolean {
    return (
        Number.isFinite(currentTime) &&
        Number.isFinite(duration) &&
        duration > 0 &&
        currentTime >= duration - END_EPSILON_SECONDS
    );
}

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|bmp)(\?|#|$)/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogg|ogv)(\?|#|$)/i;

function urlHasImageExt(url: string): boolean {
    return IMAGE_EXT.test(stripImageProxy(url));
}

function urlHasVideoExt(url: string): boolean {
    return VIDEO_EXT.test(stripImageProxy(url));
}

function mediaTypeKind(mediaType: ScrollItem['mediaType']): 'image' | 'video' | 'text' | null {
    if (mediaType === 'Image') return 'image';
    if (mediaType === 'Video') return 'video';
    if (mediaType === 'Discussion') return 'text';
    return null;
}

function isEmbedVideo(url: string | null | undefined): boolean {
    return !!url && !!embedProviderForUrl(url);
}

function isDirectVideo(item: ScrollItem): boolean {
    return !!item.videoUrl || (!!item.url && urlHasVideoExt(item.url));
}

function isImage(item: ScrollItem): boolean {
    return !!item.url && urlHasImageExt(item.url);
}

export function classifyScrollItem(item: ScrollItem): 'image' | 'video' | 'text' | 'link' {
    const explicit = mediaTypeKind(item.mediaType);
    if (explicit) return explicit;
    if (isEmbedVideo(item.url)) return 'video';
    if (isDirectVideo(item)) return 'video';
    if (isImage(item)) return 'image';
    if (item.url) return 'link';
    return 'text';
}

/**
 * All images for the scroll view: the item's own media first, then any
 * image links embedded in the markdown body, deduped.
 */
const MARKDOWN_IMAGE_OPEN = '![';
const IMAGE_WHITESPACE = /\s/;

/**
 * Markdown image-link targets in order, without a regex. The old global
 * pattern backtracked across repeated image runs; indexOf finds each
 * delimiter once and every character is visited once, so this is linear
 * in the body length. Matches the old pattern exactly: any alt text
 * without a closing bracket, then a paren-wrapped non-space run.
 */
function markdownImageLinkUrls(body: string): string[] {
    const urls: string[] = [];
    let from = 0;
    while (from < body.length) {
        const bang = body.indexOf(MARKDOWN_IMAGE_OPEN, from);
        if (bang < 0) break;
        const closeBracket = body.indexOf(']', bang + MARKDOWN_IMAGE_OPEN.length);
        if (closeBracket < 0) break;
        if (body.charAt(closeBracket + 1) !== '(') {
            from = bang + 1;
            continue;
        }
        const urlStart = closeBracket + 2;
        let runEnd = urlStart;
        while (runEnd < body.length && !IMAGE_WHITESPACE.test(body.charAt(runEnd))) runEnd++;
        const lastClose = body.lastIndexOf(')', runEnd - 1);
        if (lastClose < urlStart + 1) {
            from = bang + 1;
            continue;
        }
        urls.push(body.slice(urlStart, lastClose));
        from = lastClose + 1;
    }
    return urls;
}

/**
 * All images for the scroll view: the item's own media first, then any
 * image links embedded in the markdown body, deduped.
 */
export function extractImageUrls(item: ScrollItem): string[] {
    const urls: string[] = [];
    const push = (url: string | null): void => {
        if (url && urlHasImageExt(url) && !urls.includes(url)) urls.push(url);
    };
    push(item.url ?? null);
    if (item.body) {
        for (const link of markdownImageLinkUrls(item.body)) {
            if (link !== item.url) push(link);
        }
    }
    return urls;
}

/** Best-effort aspect ratio from a media URL (e.g. pictrs `..._1280x720.png`), null otherwise. */
export function aspectRatioFromUrl(url: string | null): number | null {
    if (!url) return null;
    const match = stripImageProxy(url).match(/_(\d{2,4})x(\d{2,4})\./);
    if (!match) return null;
    const w = Number(match[1]);
    const h = Number(match[2]);
    return w > 0 && h > 0 ? w / h : null;
}

// ---- embed providers ----

export interface ResolvedVideo {
    /** First source to try. */
    src: string | null;
    poster: string | null;
    /** Additional sources to try in order if playback fails. */
    candidates: string[];
}

/**
 * Resolves a direct media source for the scroll player. Only used for
 * non-embed videos; embed-site posts are played through the provider's
 * official iframe player (see the embeds registry) instead of a <video>.
 */
export function resolveVideoUrl(videoUrl: string | null): ResolvedVideo {
    if (!videoUrl) return { src: null, poster: null, candidates: [] };
    // embed-site pages must go through the iframe player, never a <video> element
    if (embedProviderForUrl(videoUrl)) return { src: null, poster: null, candidates: [] };
    const safe = safeUrl(videoUrl);
    return safe ? { src: safe, poster: null, candidates: [] } : { src: null, poster: null, candidates: [] };
}
