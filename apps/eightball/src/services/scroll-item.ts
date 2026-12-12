import type { ScrollItem } from 'vertical-scroll-component';
import type { CanonicalItem, MediaRef, PostContentType } from '../types';
import { displayTitle, primaryMediaUrl } from './canonical/canonical-item';
import { timeAgo } from './format';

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

/** Maps a canonical item onto the shared scroller's slide shape. */
export function toScrollItem(item: CanonicalItem): ScrollItem {
    const videoRef = firstRef(item, ['video', 'embed']);
    const linkRef = firstRef(item, ['link']);
    const imageUrls = imageUrlsOf(item);
    const thumbnail = item.extras['thumbnailUrl'];
    const scrollItem: ScrollItem = {
        id: item.canonicalId,
        title: displayTitle(item),
        body: item.software === 'mastodon' ? (item.bodyHtml ?? item.bodyText) : item.bodyText,
        url: primaryMediaUrl(item),
        mediaType: mediaTypeOf(item),
        imageUrls,
        videoUrl: videoRef?.url ?? null,
        thumbnailUrl: typeof thumbnail === 'string' ? thumbnail : (imageUrls[0] ?? null),
        linkUrl: item.linkUrl ?? linkRef?.url ?? null,
        nsfw: item.sensitive,
        originalUrl: item.canonicalId,
        metaLine: `${item.group?.title ?? item.instanceHost} • ${item.author.displayName ?? item.author.name} • ${timeAgo(item.publishedAt)}`,
        stats: {
            up: item.counts.upvotes ?? item.counts.favourites ?? 0,
            down: item.counts.downvotes ?? 0,
            comments: item.counts.replies ?? 0,
        },
    };
    return scrollItem;
}
