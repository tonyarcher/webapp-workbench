export interface Folder {
    id: string;
    title: string;
    createdAt: number;
    sortOrder?: number | undefined;
}

export interface SavedSearch {
    id: string;
    title: string;
    query: string;
    scopeKind: SearchScopeKind;
    scopeId?: string | undefined;
    sortOrder?: number | undefined;
    createdAt: number;
    unread: number;
    alert?: boolean | undefined;
    alertPush?: boolean | undefined;
}

export interface Feed {
    id: string;
    title: string;
    url: string;
    siteUrl?: string | undefined;
    icon?: string | undefined;
    folderIds: string[];
    unread: number;
    addedAt: number;
    lastFetchedAt?: number | undefined;
    lastError?: string | undefined;
    consecutiveFailures?: number | undefined;
    status?: 'ok' | 'stale' | 'unreachable' | undefined;
    movedToUrl?: string | undefined;
    sourceKind?: string | undefined;
    pageUrl?: string | undefined;
    itemSelector?: string | undefined;
}

export type SnapshotSource =
    { kind: 'saved'; articleId: string } | { kind: 'board'; boardId: string; articleId: string };

export interface Article {
    id: string;
    feedId: string;
    guid: string;
    title: string;
    link?: string | undefined;
    author?: string | undefined;
    summary?: string | undefined;
    content?: string | undefined;
    bodyWords?: number | undefined;
    published: number;
    fetchedAt: number;
    read: 0 | 1;
    /** Local clock time of the unread-to-read flip; absent for legacy reads. */
    readAt?: number | undefined;
    starred: boolean;
    normLink?: string | undefined;
    comments?: number | undefined;
    popularity: number;
    engagement?: number | undefined;
    hot: number;
    scores?:
        | {
              worthy: number;
              interest: number;
              topic?: string | undefined;
              popularityOutlook: number;
              readability: number;
              scoredAt?: number | undefined;
              model?: string | undefined;
          }
        | undefined;
    /** Learned topic cluster label/growth from B7 metadata, when available. */
    clusterLabel?: string | undefined;
    clusterGrowth?: number | undefined;
    /** Per-reader affinity boost used by NEED ranking/headsup metadata. */
    affinity?: number | undefined;
    /** Other same-story members grouped under this canonical row (B2 dedup). */
    duplicates?: Article[] | undefined;
    /** Server-backed saved/board body to load on open, never on list paint. */
    snapshotSource?: SnapshotSource | undefined;
}

/** E2 similar-feed recommendation with plain-word reasons. */
export interface SimilarFeedRecommendation {
    feedId: string;
    title: string;
    xmlUrl: string;
    coReaders: number;
    reasons: string[];
}

export interface SimilarFeedsResponse {
    feedId: string;
    feedTitle: string;
    recommendations: SimilarFeedRecommendation[];
}
/** C5 user highlight colors; kept in sync with the API allowlist. */
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';

/** One reader-highlighted passage in an article, anchored by quote + context. */
export interface ArticleHighlight {
    id: string;
    articleId: string;
    quote: string;
    prefix: string | null;
    suffix: string | null;
    color: HighlightColor;
    note: string | null;
    createdAt: number;
}

/** A highlight with its article/feed context, for the notes view. */
export interface HighlightNoteEntry extends ArticleHighlight {
    articleTitle: string;
    feedId: string;
    feedTitle: string | null;
    publishedAt: number;
}

export type ArticleSort = 'hot' | 'newest' | 'oldest' | 'need';
export type ListViewType = 'detailed' | 'headline' | 'cards' | 'slideshow';
export type ListDensity = 'comfortable' | 'compact';
export type FeedSort = 'alpha' | 'unread';

export type SearchScopeKind = 'all' | 'folder' | 'feed';

/** Extractive key lines plus typed why signals from the decision model. */
export interface RowHighlight {
    available: boolean;
    excerpts: HighlightExcerpt[];
    interesting?: number | null;
    spam?: number | null;
}

export interface AskResult {
    articleId: string;
    title: string;
    text: string;
    score: number;
    link?: string | undefined;
    feedTitle?: string | undefined;
    publishedAt?: number | undefined;
}

export interface AskRequestBody {
    question: string;
    scope?: string | undefined;
    fromMs?: number | undefined;
    toMs?: number | undefined;
    limit?: number | undefined;
}

export interface HighlightExcerpt {
    index: number;
    text: string;
    score: number;
}

export interface Board {
    id: string;
    title: string;
    createdAt: number;
    sortOrder?: number | undefined;
    shared?: boolean | undefined;
}

export interface SharedBoard {
    title: string;
    entries: BoardEntry[];
}

export interface BoardEntry {
    id: string;
    articleId: string;
    feedId?: string | undefined;
    feedTitle?: string | undefined;
    title: string;
    link?: string | undefined;
    author?: string | undefined;
    summary?: string | undefined;
    content?: string | undefined;
    contentPending?: boolean | undefined;
    published?: number | undefined;
    note: string;
    addedAt: number;
    sortOrder?: number | undefined;
}
export interface BoardEvidencePin {
    id: string;
    boardId: string;
    articleId: string;
    articleTitle: string;
    feedTitle?: string | undefined;
    link?: string | undefined;
    evidenceId: string;
    kind: string;
    text: string;
    note: string;
    addedAt: number;
    sortOrder?: number | undefined;
}
export interface SavedArticleSnapshot {
    id: string;
    articleId?: string | undefined;
    feedId?: string | undefined;
    feedTitle?: string | undefined;
    title: string;
    link?: string | undefined;
    author?: string | undefined;
    summary?: string | undefined;
    content?: string | undefined;
    contentPending?: boolean | undefined;
    published?: number | undefined;
    savedAt: number;
}

/** One queued offline action (H1 outbox), replayed in queuedAt order. */
export interface OutboxOp {
    id: string;
    kind: 'article-read' | 'article-star' | 'board-note';
    articleId: string;
    boardId?: string | undefined;
    read?: boolean | undefined;
    starred?: boolean | undefined;
    note?: string | undefined;
    attempts?: number | undefined;
    queuedAt: number;
}

/** The tabs of the one settings area. Each is a real route, so every tab deep-links. */
export type SettingsSection =
    | 'general'
    | 'organize'
    | 'feed-health'
    | 'mute-filters'
    | 'privacy'
    | 'ai-connections'
    | 'stats'
    | 'glossary'
    | 'interests'
    | 'sources'
    | 'themes';

export type View =
    | { kind: 'all' }
    | { kind: 'folder'; id: string }
    | { kind: 'interesting'; id: string }
    | { kind: 'feed'; id: string }
    | { kind: 'brief' }
    | { kind: 'today' }
    | { kind: 'alerts' }
    | { kind: 'frontpage' }
    | { kind: 'focus' }
    | { kind: 'settings'; section: SettingsSection }
    | { kind: 'saved' }
    | { kind: 'shared'; url?: string | undefined; title?: string | undefined; text?: string | undefined }
    | { kind: 'backgrounder' }
    | { kind: 'listen' }
    | { kind: 'notes' }
    | { kind: 'coverage' }
    | { kind: 'ask' }
    | { kind: 'health' }
    | { kind: 'boards' }
    | { kind: 'board'; id: string }
    | { kind: 'shared-board'; token: string }
    | { kind: 'storyline'; id: string }
    | { kind: 'explore' }
    | { kind: 'entities' }
    | { kind: 'dossier'; key: string }
    | {
          kind: 'search';
          scope?: SearchScopeKind | undefined;
          id?: string | undefined;
          q?: string | undefined;
          savedId?: string | undefined;
      };

export interface ParsedItem {
    guid: string;
    title: string;
    link?: string | undefined;
    author?: string | undefined;
    summary?: string | undefined;
    content?: string | undefined;
    media?: string | undefined;
    comments?: number | undefined;
    published: number;
}

export interface ParsedFeed {
    title: string;
    siteUrl?: string | undefined;
    items: ParsedItem[];
    icon?: string | undefined;
}

export interface OpmlSource {
    title: string;
    xmlUrl: string;
    htmlUrl?: string | undefined;
}

export type OpmlNode = OpmlSource | OpmlFolder;

export interface OpmlFolder {
    title: string;
    children: OpmlNode[];
}

export interface EditionExcerpt {
    articleId: string;
    title: string;
    text: string;
    /** Jev key-line score for K1 tiers; absent on legacy rows or when Jev is unavailable. */
    score?: number | undefined;
}

export interface EditionSection {
    id: string;
    topic?: string | undefined;
    title: string;
    summary?: string | undefined;
    opinion?: string | undefined;
    articleIds: string[];
    excerpts?: EditionExcerpt[] | undefined;
    scores?:
        | { worthy: number; interest: number; newness?: number | undefined; popularity?: number | undefined }
        | undefined;
    verified?: boolean | undefined;
    delta?: 'new' | 'steady' | undefined;
}

export type EditionStatus = 'ready' | 'building' | 'failed';

/** K1 one rendered tier section: a cited excerpt list plus its source section. */
export interface EditionTierSection {
    id: string;
    title: string;
    topic?: string | undefined;
    delta?: 'new' | 'steady' | undefined;
    items: EditionExcerpt[];
}

/** K1 three tiers built server-side from the same cited sections. */
export interface EditionTiers {
    minute: EditionTierSection[];
    five: EditionTierSection[];
    deep: EditionTierSection[];
}

export interface Edition {
    id: string;
    generatedAt: number;
    windowHours: number;
    status: EditionStatus;
    model?: string | undefined;
    opinion?: string | undefined;
    sections: EditionSection[];
    tiers?: EditionTiers | undefined;
}

export interface EditionMeta {
    id: string;
    generatedAt: number;
    windowHours: number;
    status: EditionStatus;
}
