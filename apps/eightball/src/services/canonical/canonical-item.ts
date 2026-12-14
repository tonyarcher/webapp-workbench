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

// Block-level tags whose boundary becomes a space in the text projection.
const SPACE_BOUNDARY_TAGS = new Set(['br', 'p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
// Raw-text elements whose contents are not prose and never reach the text.
const RAW_TEXT_TAGS = new Set(['script', 'style']);
const TAG_NAME_PATTERN = /^\/?([a-zA-Z][a-zA-Z0-9]*)/;
const ENTITY_PATTERN = /&(#?\d+|[a-zA-Z][a-zA-Z0-9]+);/g;
const DECIMAL_RADIX = 10;
const FALLBACK_TITLE_MAX_LENGTH = 120;
const MAX_CODE_POINT = 0x10ffff;
// Entities decode after the tag scan, exactly once, so a decoded '<' is
// inert text in the projection and can never re-form markup: scanning
// already happened, and every bodyText sink renders text nodes.
const LEFT_ANGLE_REPLACEMENT = '<';
const RIGHT_ANGLE_REPLACEMENT = '>';
const LEFT_ANGLE_CODE_POINT = 0x3c;
const RIGHT_ANGLE_CODE_POINT = 0x3e;
// Core named entities decoded in the same single pass as the rest.
const CORE_ENTITIES = new Map([
    ['nbsp', ' '],
    ['lt', LEFT_ANGLE_REPLACEMENT],
    ['gt', RIGHT_ANGLE_REPLACEMENT],
    ['quot', '"'],
    ['amp', '&'],
]);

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

/** Index of the '>' closing the tag at `open`, skipping quoted attribute values. */
function tagCloseIndex(html: string, open: number): number {
    let quote = '';
    for (let i = open + 1; i < html.length; i++) {
        const ch = html[i] ?? '';
        if (quote) {
            if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") {
            quote = ch;
        } else if (ch === '>') {
            return i;
        }
    }
    return -1;
}

/**
 * Drop markup by scanning, not by pattern replacement: walk the source,
 * skip each tag (and script/style bodies whole), and emit a space at
 * block boundaries. A regex strip is exactly the incomplete sanitization
 * CodeQL flags, and it cannot tell a tag from text by construction.
 */
function stripTagsByScan(html: string): string {
    let out = '';
    let index = 0;
    while (index < html.length) {
        const open = html.indexOf('<', index);
        if (open === -1) {
            out += html.slice(index);
            break;
        }
        out += html.slice(index, open);
        const close = tagCloseIndex(html, open);
        if (close === -1) {
            out += html.slice(open);
            break;
        }
        const inner = html.slice(open + 1, close).trim();
        const name = TAG_NAME_PATTERN.exec(inner)?.[1]?.toLowerCase() ?? '';
        const closing = inner.startsWith('/');
        if (SPACE_BOUNDARY_TAGS.has(name)) out += ' ';
        index = close + 1;
        if (!closing && RAW_TEXT_TAGS.has(name)) {
            const closer = html.toLowerCase().indexOf(`</${name}`, index);
            if (closer === -1) break;
            const end = html.indexOf('>', closer);
            if (end === -1) break;
            index = end + 1;
        }
    }
    return out;
}

function stripHtmlText(html: string): string {
    const withSpaces = stripTagsByScan(html);
    // Single left-to-right decode pass. Entities resolve through one map
    // lookup (never chained replacements), each exactly once, so decoding
    // cannot re-form markup and double-encoded text stays inert.
    const decoded = withSpaces.replace(ENTITY_PATTERN, (entity: string, body: string) => {
        if (body.startsWith('#')) {
            const codePoint = Number.parseInt(body.slice(1), DECIMAL_RADIX);
            if (codePoint === LEFT_ANGLE_CODE_POINT) return LEFT_ANGLE_REPLACEMENT;
            if (codePoint === RIGHT_ANGLE_CODE_POINT) return RIGHT_ANGLE_REPLACEMENT;
            return codePoint >= 0 && codePoint <= MAX_CODE_POINT ? String.fromCodePoint(codePoint) : entity;
        }
        return CORE_ENTITIES.get(body) ?? NAMED_ENTITIES[entity] ?? entity;
    });
    return decoded.replace(/\s+/g, ' ').trim();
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

/**
 * The item's primary outbound URL: its link, else the first video/embed,
 * else the first image. Audio and poll refs never qualify, so cards and
 * scroll slides agree on where an item links.
 */
export function primaryMediaUrl(item: CanonicalItem): string | null {
    const videoRef = item.media.find((ref) => ref.kind === 'video' || ref.kind === 'embed');
    const imageRef = item.media.find((ref) => ref.kind === 'image');
    const url = item.linkUrl ?? videoRef?.url ?? imageRef?.url ?? null;
    return url;
}

/** The title a card shows: the item title, else a text excerpt. */
export function displayTitle(item: CanonicalItem): string {
    const title =
        item.title ?? item.contentWarning ?? item.bodyText?.slice(0, FALLBACK_TITLE_MAX_LENGTH) ?? item.canonicalUrl;
    return title;
}
