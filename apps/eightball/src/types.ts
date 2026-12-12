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

export interface PostPage {
    posts: LemmyPost[];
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
}

// ---- auth ----

/** Per-instance login session; the jwt is the only credential kept (never the password). */
export interface AuthSession {
    jwt: string;
    username: string;
}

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
    | { kind: 'communities' }
    | { kind: 'community'; communityId: number }
    | { kind: 'settings' };

// ---- persistence ----

export interface PostsCacheEntry {
    key: string;
    posts: LemmyPost[];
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
