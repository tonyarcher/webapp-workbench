// ---- api enums ----

export type FeedType = 'All' | 'Local' | 'Subscribed' | 'ModeratorView';
/** Post feeds additionally accept Lemmy's newest Suggested listing (posts only). */
export type PostFeedType = FeedType | 'Suggested';
export type ViewMode = 'list' | 'scroll';
export type NsfwFilter = 'Include' | 'Exclude' | 'Only';
export const NSFW_FILTERS: NsfwFilter[] = ['Include', 'Exclude', 'Only'];
export type PostSort =
    | 'Active'
    | 'Hot'
    | 'New'
    | 'Old'
    | 'MostComments'
    | 'NewComments'
    | 'TopHour'
    | 'TopSixHour'
    | 'TopTwelveHour'
    | 'TopDay'
    | 'TopWeek'
    | 'TopMonth'
    | 'TopThreeMonths'
    | 'TopSixMonths'
    | 'TopNineMonths'
    | 'TopYear'
    | 'TopAll'
    | 'Controversial'
    | 'Scaled';
export type CommunitySort =
    | 'Active'
    | 'Hot'
    | 'New'
    | 'Old'
    | 'MostComments'
    | 'NewComments'
    | 'TopHour'
    | 'TopSixHour'
    | 'TopTwelveHour'
    | 'TopDay'
    | 'TopWeek'
    | 'TopMonth'
    | 'TopThreeMonths'
    | 'TopSixMonths'
    | 'TopNineMonths'
    | 'TopYear'
    | 'TopAll'
    | 'Controversial'
    | 'Scaled';

// ---- adapted domain models (subset of Lemmy's API shapes we actually render) ----

export interface LemmyCommunity {
    id: number;
    name: string;
    title: string;
    actorId: string;
    local: boolean;
    icon: string | null;
    banner: string | null;
    description: string | null;
    published: string;
    subscribers: number;
    posts: number;
    comments: number;
    subscribed: boolean;
    blocked: boolean;
}

export type PostContentType = 'Image' | 'Video' | 'Link' | 'Discussion';

export interface LemmyPost {
    id: number;
    name: string;
    url: string | null;
    body: string | null;
    thumbnailUrl: string | null;
    nsfw: boolean;
    pinnedLocal: boolean;
    pinnedCommunity: boolean;
    published: string;
    communityId: number;
    communityName: string;
    communityActorId: string;
    communityTitle: string;
    communityIcon: string | null;
    creatorActorId: string;
    creatorName: string;
    creatorDisplayName: string | null;
    creatorAvatar: string | null;
    score: number;
    upvotes: number;
    downvotes: number;
    comments: number;
    myVote: number | null;
    /** Canonical link on the source instance (ap_id), used to open the original post. */
    postUrl: string;
    /** Detected content kind, drives the scroll view rendering. */
    postType: PostContentType | null;
    /** Image(s) for the scroll view; more than one renders a carousel. */
    imageUrls: string[];
    videoUrl: string | null;
    linkUrl: string | null;
}

// ---- canonical item model (S1) ----
// One lossless item shape across software: a small canonical core plus an
// extras bag that preserves every software-specific field the core does
// not unify. Adapters in services/canonical-item.ts are the only place
// wire shapes become canonical items.

export type MediaRefKind = 'image' | 'video' | 'audio' | 'embed' | 'link' | 'poll';

export interface CanonicalPoll {
    options: { title: string; votes: number }[];
    expiresAt: string | null;
    /** Indices into options the reader voted for; empty when not voted. */
    votedIndices: number[];
    multiple: boolean;
}

export interface MediaRef {
    kind: MediaRefKind;
    url: string | null;
    urls: string[];
    altText: string | null;
    sensitive: boolean;
    poll: CanonicalPoll | null;
}

export interface CanonicalAuthor {
    /** ActivityPub actor id (canonical identity). */
    actorId: string;
    /** Display address: acct on Mastodon, actor URL on Lemmy-family. */
    address: string;
    /** Short username on the home instance. */
    name: string;
    displayName: string | null;
    avatarUrl: string | null;
}

export interface CanonicalGroup {
    actorId: string;
    name: string;
    title: string | null;
    iconUrl: string | null;
}

export interface CanonicalCounts {
    upvotes: number | null;
    downvotes: number | null;
    favourites: number | null;
    boosts: number | null;
    /** Null when the software did not report a reply/comment count. */
    replies: number | null;
}

export interface CanonicalItem {
    /** ActivityPub id where the software provides one, else canonical URL. */
    canonicalId: string;
    canonicalUrl: string;
    software: Software;
    /** Instance the item was loaded through (its counts are read from here). */
    instanceHost: string;
    author: CanonicalAuthor;
    group: CanonicalGroup | null;
    title: string | null;
    bodyText: string | null;
    bodyHtml: string | null;
    contentWarning: string | null;
    sensitive: boolean;
    language: string | null;
    publishedAt: string;
    editedAt: string | null;
    visibility: string | null;
    media: MediaRef[];
    counts: CanonicalCounts;
    linkUrl: string | null;
    /** Software-specific fields the core does not unify, preserved verbatim. */
    extras: Record<string, unknown>;
}

/** Mastodon-API status wire shape; defined by fediverse-client and re-exported here. */
export type { MastodonStatusWire } from 'fediverse-client';

export interface LemmySite {
    name: string;
    actorId: string;
    version: string;
    icon: string | null;
    description: string | null;
}

/** Which fediverse software an instance runs, determined by probing its API. */
export type Software = 'lemmy' | 'piefed' | 'mastodon' | 'unknown';

/**
 * What a probe learned about one instance. Fields are null when the
 * instance did not report them: absence is recorded as absence, never
 * invented, so callers can show honest "not reported" states.
 */
export interface InstanceCapabilities {
    /** Software name as reported by the instance (verbatim for nodeinfo). */
    softwareName: string;
    softwareVersion: string;
    streamingApiUrl: string | null;
    registrationOpen: boolean | null;
    approvalRequired: boolean | null;
    maxPostCharacters: number | null;
    maxMediaAttachments: number | null;
    maxPollOptions: number | null;
    /** Endpoint paths that answered during probing, in probe order. */
    probedEndpoints: string[];
}

export interface SiteResult {
    site: LemmySite;
    software: Software;
    capabilities: InstanceCapabilities;
}

// ---- api responses ----

/**
 * Wire-shaped page returned by the Lemmy/PieFed service layer (S1b: internal
 * to the wire adapters now). The query layer converts these to canonical
 * pages before anything caches or renders them.
 */
export interface LemmyPostPage {
    posts: LemmyPost[];
    page: number;
}

/** Query-layer page of canonical items (S1b): feeds, cache, and UI speak this. */
export interface CanonicalPostPage {
    items: CanonicalItem[];
    page: number;
}

export interface CommunityPage {
    communities: LemmyCommunity[];
    page: number;
}

// ---- app settings ----

export interface Settings {
    instance: string;
    feedType: PostFeedType;
    communityType: FeedType;
    postSort: PostSort;
    communitySort: CommunitySort;
    nsfwFilter: NsfwFilter;
    viewMode: ViewMode;
    /** Wire dealer weights (W2 sliders); absent = defaults. */
    wireWeights?: WireWeights;
    /** 'system' follows prefers-color-scheme; absent = system. */
    theme?: ThemeSetting;
    /** Hosts whose feeds make up the unified Sloup stream; absent = active instance only. */
    wireSources?: string[];
}

/** User-configurable Wire dealer weights (W2): each 0-100 except handSize (5-9). */
export interface WireWeights {
    timesUp: number;
    hotness: number;
    recency: number;
    storyFlow: number;
    chaos: number;
    handSize: number;
}

export type ThemeSetting = 'system' | 'dark' | 'light' | 'oled';

export const DEFAULT_WIRE_WEIGHTS: WireWeights = {
    timesUp: 80,
    hotness: 60,
    recency: 50,
    storyFlow: 70,
    chaos: 30,
    handSize: 7,
};

// ---- auth ----

/** Per-instance login session; the jwt is the only credential kept (never the password). */
export interface AuthSession {
    jwt: string;
    username: string;
}

/**
 * Per-instance Mastodon OAuth app registration (B3). Defined by
 * fediverse-client; Eightball stores it in its local auth store beside
 * the session it mints. The client secret is never exported or logged.
 */
export type { MastodonAppRegistration } from 'fediverse-client';

// ---- servers ----

/** A server the user has connected to; persisted per host. */
export interface ServerRecord {
    host: string;
    name: string;
    software: Software;
    /** Probe capabilities persisted at add/refresh time; absent on legacy records. */
    capabilities?: InstanceCapabilities;
    addedAt: number;
    lastUsedAt: number;
}

/** A suggested server shown in the popular picker (bundled + live registry). */
export interface PopularServer {
    host: string;
    name: string;
    nsfw: boolean;
}

// ---- routing ----

export type View =
    | { kind: 'feed' }
    | { kind: 'sloup' }
    | { kind: 'communities' }
    | { kind: 'community'; communityId: number }
    | { kind: 'settings' };

// ---- persistence ----

export interface PostsCacheEntry {
    key: string;
    items: CanonicalItem[];
    fetchedAt: number;
}

export interface CommunitiesCacheEntry {
    key: string;
    communities: LemmyCommunity[];
    fetchedAt: number;
}

// ---- misc ----

export const POST_SORTS: PostSort[] = [
    'Active',
    'Hot',
    'New',
    'Old',
    'MostComments',
    'NewComments',
    'TopHour',
    'TopSixHour',
    'TopTwelveHour',
    'TopDay',
    'TopWeek',
    'TopMonth',
    'TopThreeMonths',
    'TopSixMonths',
    'TopNineMonths',
    'TopYear',
    'TopAll',
    'Controversial',
    'Scaled',
];

export const COMMUNITY_SORTS: CommunitySort[] = POST_SORTS;

/** PieFed supports a subset of the Lemmy post sorts. */
export const PIEFED_POST_SORTS: PostSort[] = [
    'Active',
    'Hot',
    'New',
    'Old',
    'TopHour',
    'TopSixHour',
    'TopTwelveHour',
    'TopDay',
    'TopWeek',
    'TopMonth',
    'TopThreeMonths',
    'TopSixMonths',
    'TopNineMonths',
    'TopYear',
    'TopAll',
    'Scaled',
];

/** PieFed supports a much smaller community sort set. */
export const PIEFED_COMMUNITY_SORTS: CommunitySort[] = ['Active', 'Hot', 'New', 'Old', 'TopAll'];

export function postSortsFor(software: Software): PostSort[] {
    return software === 'piefed' ? PIEFED_POST_SORTS : POST_SORTS;
}

export function communitySortsFor(software: Software): CommunitySort[] {
    return software === 'piefed' ? PIEFED_COMMUNITY_SORTS : COMMUNITY_SORTS;
}

/** Wire shape of Lemmy's site payload (the subset this app renders). */
export interface RawLemmySite {
    name: string;
    actor_id: string;
    version: string;
    icon: string | null;
    description: string | null;
    /** Lemmy registration mode ('Open' | 'RequireApplication' | 'Closed') when reported. */
    registration_mode?: string | null;
}

export function mapLemmySite(site: RawLemmySite): LemmySite {
    const mapped: LemmySite = {
        name: site.name,
        actorId: site.actor_id,
        version: site.version,
        icon: site.icon,
        description: site.description,
    };
    return mapped;
}

/** Capabilities for the Lemmy/PieFed leg; fields the site payload lacks stay null. */
export function lemmyCapabilities(
    softwareName: string,
    version: string,
    registrationMode: string | null | undefined,
    probedEndpoints: string[],
): InstanceCapabilities {
    const capabilities: InstanceCapabilities = {
        softwareName,
        softwareVersion: version,
        streamingApiUrl: null,
        registrationOpen: registrationMode ? registrationMode !== 'Closed' : null,
        approvalRequired: registrationMode ? registrationMode === 'RequireApplication' : null,
        maxPostCharacters: null,
        maxMediaAttachments: null,
        maxPollOptions: null,
        probedEndpoints,
    };
    return capabilities;
}

export const DEFAULT_SETTINGS: Settings = {
    instance: 'lemmy.ml',
    feedType: 'All',
    communityType: 'All',
    postSort: 'Hot',
    communitySort: 'Hot',
    nsfwFilter: 'Include',
    viewMode: 'list',
};

export const PAGE_SIZE = 20;
export const CACHE_TTL_MS = 600_000;
