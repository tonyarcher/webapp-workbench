// Canonical item adapters (S1): Lemmy/PieFed posts and Mastodon statuses
// become CanonicalItems. The core carries only what every software means
// the same way; everything else lands in extras verbatim (the adapter
// captures the remainder generically, so a new wire field is preserved
// losslessly instead of silently dropped). Boost unwrapping happens in
// the B2 provider before this adapter sees a status, not here.
import { embedProviderForUrl } from '../embeds';
import { classifyPost, extractImageUrls } from '../post-media';
import type {
    CanonicalAuthor,
    CanonicalCounts,
    CanonicalGroup,
    CanonicalItem,
    LemmyPost,
    MastodonStatusWire,
    MediaRef,
} from '../../types';

const HTML_TAG_PATTERN = /<[^>]*>/g;
const HTML_SPACING_PATTERN = /<br\s*\/?>|<\/(?:p|div|li|tr|h[1-6])>/gi;
const HTML_NUMERIC_ENTITY_PATTERN = /&#(\d+);/g;
const DECIMAL_RADIX = 10;
const HASH_MULTIPLIER = 31;
const FALLBACK_TITLE_MAX_LENGTH = 120;
const MAX_CODE_POINT = 0x10ffff;

// Named entities beyond the core five, decoded for the plain-text projection.
const NAMED_ENTITIES: Record<string, string> = {
    '&hellip;': '…',
    '&mdash;': '—',
    '&ndash;': '–',
    '&lsquo;': '‘',
    '&rsquo;': '’',
    '&ldquo;': '“',
    '&rdquo;': '”',
};

function stripHtmlText(html: string): string {
    const withSpaces = html.replace(HTML_SPACING_PATTERN, ' ');
    let stripped = withSpaces
        .replace(HTML_TAG_PATTERN, '')
        .replaceAll('&nbsp;', ' ')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&quot;', '"')
        .replaceAll('&#39;', "'")
        .replaceAll('&amp;', '&');
    for (const [entity, replacement] of Object.entries(NAMED_ENTITIES)) {
        stripped = stripped.replaceAll(entity, replacement);
    }
    stripped = stripped.replace(HTML_NUMERIC_ENTITY_PATTERN, (match, code: string) => {
        const codePoint = Number.parseInt(code, DECIMAL_RADIX);
        return codePoint >= 0 && codePoint <= MAX_CODE_POINT ? String.fromCodePoint(codePoint) : match;
    });
    return stripped.replace(/\s+/g, ' ').trim();
}

/**
 * The image URLs an image post actually renders with: extracted from the
 * post URL/body, plus any carried only in imageUrls, thumbnail last resort.
 * Single source for both the media ref and the thumbnail-used check.
 */
function lemmyImageUrls(post: LemmyPost): string[] {
    const urls = [...extractImageUrls(post)];
    for (const carried of post.imageUrls) {
        if (!urls.includes(carried)) urls.push(carried);
    }
    if (urls.length === 0 && post.thumbnailUrl) urls.push(post.thumbnailUrl);
    return urls;
}

function lemmyMediaRefs(post: LemmyPost): MediaRef[] {
    const refs: MediaRef[] = [];
    const kind = classifyPost(post);
    if (kind === 'video') {
        const url = post.videoUrl ?? post.url;
        if (url) {
            refs.push({
                kind: embedProviderForUrl(url) ? 'embed' : 'video',
                url,
                urls: [],
                altText: null,
                sensitive: post.nsfw,
                poll: null,
            });
        }
    } else if (kind === 'image') {
        const urls = lemmyImageUrls(post);
        if (urls.length > 0) {
            refs.push({ kind: 'image', url: urls[0] ?? null, urls, altText: null, sensitive: post.nsfw, poll: null });
        }
    } else if (kind === 'link') {
        const url = post.linkUrl ?? post.url;
        if (url) {
            refs.push({ kind: 'link', url, urls: [], altText: null, sensitive: post.nsfw, poll: null });
        }
    }
    return refs;
}

/** Map a Lemmy/PieFed post onto the canonical core; the rest survives in extras. */
export function fromLemmyPost(post: LemmyPost, software: 'lemmy' | 'piefed', instanceHost: string): CanonicalItem {
    const {
        postUrl,
        creatorActorId,
        creatorName,
        creatorDisplayName,
        creatorAvatar,
        published,
        name,
        body,
        nsfw,
        communityActorId,
        communityName,
        communityTitle,
        communityIcon,
        upvotes,
        downvotes,
        comments,
        imageUrls,
        videoUrl,
        linkUrl,
        thumbnailUrl,
        url,
        postType,
        ...extras
    } = post;
    const author: CanonicalAuthor = {
        actorId: creatorActorId,
        address: creatorActorId,
        name: creatorName,
        displayName: creatorDisplayName,
        avatarUrl: creatorAvatar,
    };
    const group: CanonicalGroup = {
        actorId: communityActorId,
        name: communityName,
        title: communityTitle,
        iconUrl: communityIcon,
    };
    const counts: CanonicalCounts = {
        upvotes,
        downvotes,
        favourites: null,
        boosts: null,
        replies: comments,
    };
    // The thumbnail is consumed only when it serves as the image ref;
    // otherwise preserve it in extras instead of dropping preview metadata.
    const kind = classifyPost(post);
    const thumbnailUsed = kind === 'image' && thumbnailUrl !== null && lemmyImageUrls(post).includes(thumbnailUrl);
    if (thumbnailUrl && !thumbnailUsed) {
        (extras as Record<string, unknown>)['thumbnailUrl'] = thumbnailUrl;
    }
    const item: CanonicalItem = {
        canonicalId: postUrl,
        canonicalUrl: postUrl,
        software,
        instanceHost,
        author,
        group,
        title: name,
        bodyText: body,
        bodyHtml: null,
        contentWarning: null,
        sensitive: nsfw,
        language: null,
        publishedAt: published,
        editedAt: null,
        visibility: null,
        media: lemmyMediaRefs(post),
        counts,
        linkUrl: kind === 'link' ? (linkUrl ?? url) : null,
        extras,
    };
    return item;
}

function mastodonMediaRefs(status: MastodonStatusWire): MediaRef[] {
    const refs: MediaRef[] = [];
    for (const attachment of status.media_attachments ?? []) {
        const kind =
            attachment.type === 'video' || attachment.type === 'gifv'
                ? 'video'
                : attachment.type === 'audio'
                  ? 'audio'
                  : attachment.type === 'image'
                    ? 'image'
                    : 'link';
        refs.push({
            kind,
            url: attachment.url ?? null,
            urls: attachment.url ? [attachment.url] : [],
            altText: attachment.description ?? null,
            sensitive: status.sensitive === true,
            poll: null,
        });
    }
    if (status.poll) {
        refs.push({
            kind: 'poll',
            url: null,
            urls: [],
            altText: null,
            sensitive: status.sensitive === true,
            poll: {
                options: (status.poll.options ?? []).map((option) => ({
                    title: option.title ?? '',
                    votes: option.votes_count ?? 0,
                })),
                expiresAt: status.poll.expires_at ?? null,
                votedIndices: status.poll.own_votes ?? [],
                multiple: status.poll.multiple === true,
            },
        });
    }
    if (status.card?.url) {
        refs.push({
            kind: 'link',
            url: status.card.url,
            urls: [],
            altText: status.card.title ?? null,
            sensitive: status.sensitive === true,
            poll: null,
        });
    }
    return refs;
}

const MASTODON_CORE_KEYS: ReadonlySet<string> = new Set([
    'id',
    'uri',
    'url',
    'content',
    'created_at',
    'edited_at',
    'visibility',
    'sensitive',
    'spoiler_text',
    'language',
    'replies_count',
    'favourites_count',
    'reblogs_count',
    'account',
    'media_attachments',
    'poll',
    'card',
]);

/** Map a Mastodon status onto the canonical core; the rest survives in extras. */
export function fromMastodonStatus(status: MastodonStatusWire, instanceHost: string): CanonicalItem {
    const extras: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(status)) {
        if (!MASTODON_CORE_KEYS.has(key)) extras[key] = value;
    }
    // Nested objects are only partly mapped into the core; keep the raw
    // originals so their unmapped fields (preview_url, voters_count, bot…)
    // survive losslessly alongside the mapped projections.
    extras['account'] = status.account;
    if (status.media_attachments) extras['media_attachments'] = status.media_attachments;
    if (status.poll) extras['poll'] = status.poll;
    if (status.card) extras['card'] = status.card;
    const account = status.account;
    const author: CanonicalAuthor = {
        actorId: account?.url ?? '',
        address: account?.acct ?? '',
        name: account?.username ?? '',
        displayName: account?.display_name ?? null,
        avatarUrl: account?.avatar ?? null,
    };
    const counts: CanonicalCounts = {
        upvotes: null,
        downvotes: null,
        favourites: status.favourites_count ?? null,
        boosts: status.reblogs_count ?? null,
        replies: status.replies_count ?? null,
    };
    const canonicalUrl = status.url ?? status.uri ?? `https://${instanceHost}/${status.id}`;
    const item: CanonicalItem = {
        canonicalId: status.uri ?? canonicalUrl,
        canonicalUrl,
        software: 'mastodon',
        instanceHost,
        author,
        group: null,
        title: null,
        bodyText: stripHtmlText(status.content ?? ''),
        bodyHtml: status.content ?? null,
        contentWarning: status.spoiler_text ? status.spoiler_text : null,
        sensitive: status.sensitive === true,
        language: status.language ?? null,
        publishedAt: status.created_at,
        editedAt: status.edited_at ?? null,
        visibility: status.visibility ?? null,
        media: mastodonMediaRefs(status),
        counts,
        linkUrl: status.card?.url ?? null,
        extras,
    };
    return item;
}

function numericIdFromCanonical(canonicalId: string): number {
    const tail = canonicalId.split('/').pop() ?? '';
    if (/^\d+$/.test(tail)) {
        const parsed = Number(tail);
        if (Number.isSafeInteger(parsed)) return parsed;
    }
    let hash = 0;
    for (const char of canonicalId) {
        hash = (hash * HASH_MULTIPLIER + (char.codePointAt(0) ?? 0)) | 0;
    }
    return Math.abs(hash);
}

/**
 * Interim LemmyPost-shaped projection of a canonical item, so existing
 * cards render Mastodon content until S1b switches consumers to the
 * canonical model. Software-specific counts map onto the closest Lemmy
 * nouns (Mastodon favourites display as the up count); S1b deletes this.
 */
export function toLemmyPostView(item: CanonicalItem): LemmyPost {
    const imageRefs = item.media.filter((ref) => ref.kind === 'image');
    const videoRef = item.media.find((ref) => ref.kind === 'video' || ref.kind === 'embed');
    const linkRef = item.media.find((ref) => ref.kind === 'link');
    const isMastodon = item.software === 'mastodon';
    const view: LemmyPost = {
        id: numericIdFromCanonical(item.canonicalId),
        name:
            item.title ??
            item.contentWarning ??
            item.bodyText?.slice(0, FALLBACK_TITLE_MAX_LENGTH) ??
            item.canonicalUrl,
        url: item.linkUrl ?? videoRef?.url ?? imageRefs[0]?.url ?? null,
        body: item.bodyHtml ?? item.bodyText,
        thumbnailUrl: imageRefs[0]?.url ?? null,
        nsfw: item.sensitive,
        pinnedLocal: false,
        pinnedCommunity: false,
        published: item.publishedAt,
        communityId: 0,
        communityName: item.group?.name ?? item.instanceHost,
        communityActorId: item.group?.actorId ?? '',
        communityTitle: item.group?.title ?? item.instanceHost,
        communityIcon: item.group?.iconUrl ?? null,
        creatorActorId: item.author.actorId,
        creatorName: item.author.name,
        creatorDisplayName: item.author.displayName,
        creatorAvatar: item.author.avatarUrl,
        score: isMastodon
            ? (item.counts.favourites ?? 0) + (item.counts.boosts ?? 0)
            : (item.counts.upvotes ?? 0) - (item.counts.downvotes ?? 0),
        upvotes: isMastodon ? (item.counts.favourites ?? 0) : (item.counts.upvotes ?? 0),
        downvotes: item.counts.downvotes ?? 0,
        comments: item.counts.replies ?? 0,
        myVote: item.extras['favourited'] === true ? 1 : null,
        postUrl: item.canonicalId,
        postType: imageRefs.length > 0 ? 'Image' : videoRef ? 'Video' : linkRef ? 'Link' : null,
        imageUrls: imageRefs.flatMap((ref) => (ref.urls.length > 0 ? ref.urls : ref.url ? [ref.url] : [])),
        videoUrl: videoRef?.url ?? null,
        linkUrl: item.linkUrl ?? linkRef?.url ?? null,
    };
    return view;
}
