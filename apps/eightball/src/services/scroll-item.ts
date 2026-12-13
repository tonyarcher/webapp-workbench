import type { ScrollChip, ScrollEmoji, ScrollItem, ScrollPoll } from 'vertical-scroll-component';
import type { CanonicalItem, MediaRef, PostContentType } from '../types';
import { displayTitle, primaryMediaUrl } from './canonical/canonical-item';
import { timeAgo } from './format';

const VISIBILITY_LABELS: Record<string, string> = {
    public: 'public',
    unlisted: 'unlisted',
    private: 'private',
    direct: 'direct',
};

function firstRef(item: CanonicalItem, kinds: MediaRef['kind'][]): MediaRef | undefined {
    return item.media.find((ref) => kinds.includes(ref.kind));
}

function imageUrlsOf(item: CanonicalItem): string[] {
    return item.media
        .filter((ref) => ref.kind === 'image')
        .flatMap((ref) => (ref.urls.length > 0 ? ref.urls : ref.url ? [ref.url] : []));
}

function mediaTypeOf(item: CanonicalItem): PostContentType | null {
    if (firstRef(item, ['image'])) return 'Image';
    if (firstRef(item, ['video', 'embed'])) return 'Video';
    if (firstRef(item, ['link'])) return 'Link';
    return null;
}

function recordList(value: unknown): Record<string, unknown>[] {
    if (!Array.isArray(value)) return [];
    const out: Record<string, unknown>[] = [];
    for (const entry of value) {
        if (typeof entry === 'object' && entry !== null) out.push(entry as Record<string, unknown>);
    }
    return out;
}

/** Custom emoji from the status extras (Mastodon/API servers), shortcode + url only. */
export function emojisOf(item: CanonicalItem): ScrollEmoji[] {
    const emojis: ScrollEmoji[] = [];
    for (const entry of recordList(item.extras['emojis'])) {
        const shortcode = entry['shortcode'];
        const url = entry['url'];
        if (typeof shortcode === 'string' && shortcode && typeof url === 'string' && url) {
            emojis.push({ shortcode, url });
        }
    }
    return emojis;
}

/** Mention + hashtag chips from the status extras, in source order. */
export function chipsOf(item: CanonicalItem): ScrollChip[] {
    const chips: ScrollChip[] = [];
    for (const mention of recordList(item.extras['mentions'])) {
        const acct = mention['acct'];
        const url = mention['url'];
        if (typeof acct === 'string' && acct) {
            chips.push({ label: `@${acct}`, url: typeof url === 'string' ? url : null });
        }
    }
    for (const tag of recordList(item.extras['tags'])) {
        const name = tag['name'];
        const url = tag['url'];
        if (typeof name === 'string' && name) {
            chips.push({ label: `#${name}`, url: typeof url === 'string' ? url : null });
        }
    }
    return chips;
}

/** Read-only poll from the canonical poll media ref, when present. */
export function pollOf(item: CanonicalItem): ScrollPoll | null {
    const ref = firstRef(item, ['poll']);
    if (!ref?.poll) return null;
    const poll: ScrollPoll = {
        options: ref.poll.options,
        multiple: ref.poll.multiple,
        votedIndices: ref.poll.votedIndices,
        expiresAt: ref.poll.expiresAt,
    };
    return poll;
}

/** Edited/visibility suffixes for meta lines (Mastodon texture, empty elsewhere). */
export function statusMetaSuffix(item: CanonicalItem): string {
    const parts: string[] = [];
    if (item.editedAt) parts.push('edited');
    const visibility = item.visibility ? VISIBILITY_LABELS[item.visibility] : undefined;
    if (visibility) parts.push(visibility);
    return parts.map((part) => ` • ${part}`).join('');
}

/** Maps a canonical item onto the shared scroller's slide shape. */
export function toScrollItem(item: CanonicalItem): ScrollItem {
    const videoRef = firstRef(item, ['video', 'embed']);
    const linkRef = firstRef(item, ['link']);
    const imageUrls = imageUrlsOf(item);
    const thumbnail = item.extras['thumbnailUrl'];
    const scrollItem: ScrollItem = {
        id: item.canonicalId,
        title: displayTitle(item),
        body: item.bodyText,
        url: primaryMediaUrl(item),
        mediaType: mediaTypeOf(item),
        imageUrls,
        videoUrl: videoRef?.url ?? null,
        thumbnailUrl: typeof thumbnail === 'string' ? thumbnail : (imageUrls[0] ?? null),
        linkUrl: item.linkUrl ?? linkRef?.url ?? null,
        nsfw: item.sensitive,
        originalUrl: item.canonicalId,
        metaLine: `${item.group?.title ?? item.instanceHost} • ${item.author.displayName ?? item.author.name} • ${timeAgo(item.publishedAt)}${statusMetaSuffix(item)}`,
        stats: {
            up: item.counts.upvotes ?? item.counts.favourites ?? 0,
            down: item.counts.downvotes ?? 0,
            comments: item.counts.replies ?? 0,
        },
        warning: item.contentWarning,
        poll: pollOf(item),
        emojis: emojisOf(item),
        chips: chipsOf(item),
    };
    return scrollItem;
}
