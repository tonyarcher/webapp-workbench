import { ApiDomain } from '../api-domain';

/** A learned topic group. No article text is involved in this read. */
export interface ArticleCluster {
    id: string;
    label: string;
    memberCount: number;
}

export interface ClusterMember {
    id: string;
    title: string;
    feedId: string;
    publishedAt: number;
}

export interface TopicCluster {
    id: string;
    label: string;
    memberCount: number;
    growthRate: number;
    firstSeen: number;
    lastSeen: number;
}

export function parseTopicClusters(value: unknown): TopicCluster[] {
    const items = (value as { clusters?: unknown } | null)?.clusters;
    if (!Array.isArray(items)) return [];
    return items.filter(
        (item): item is TopicCluster =>
            !!item &&
            typeof item === 'object' &&
            typeof (item as TopicCluster).id === 'string' &&
            typeof (item as TopicCluster).label === 'string' &&
            typeof (item as TopicCluster).memberCount === 'number',
    );
}

/** Cluster for the open article, or null when it has no learned topic group. */

export function parseClusterMembers(value: unknown): ClusterMember[] {
    const items = (value as { items?: unknown } | null)?.items;
    if (!Array.isArray(items)) return [];
    return items.filter(
        (item): item is ClusterMember =>
            !!item &&
            typeof item === 'object' &&
            typeof (item as ClusterMember).id === 'string' &&
            typeof (item as ClusterMember).title === 'string' &&
            typeof (item as ClusterMember).feedId === 'string' &&
            typeof (item as ClusterMember).publishedAt === 'number',
    );
}

/** Member summaries for one learned topic cluster, owned by the current reader. */

export interface StorylineEntry {
    articleId: string;
    title: string;
    link?: string | undefined;
    feedId: string;
    feedTitle?: string | undefined;
    publishedAt: number;
    summary?: string | undefined;
    origin?: boolean | undefined;
    newSource?: boolean | undefined;
    key?: boolean | undefined;
}

export interface StorylineRecent {
    articleId: string;
    title: string;
    link?: string | undefined;
    publishedAt: number;
}

export interface Storyline {
    cluster: TopicCluster;
    totalMembers: number;
    timeline: StorylineEntry[];
    standsNow: { latestAt: number; sourceCount: number; recent: StorylineRecent[] } | null;
}

function parseStorylineEntry(value: unknown): StorylineEntry | null {
    if (typeof value !== 'object' || value === null) return null;
    const entry = value as Record<string, unknown>;
    if (typeof entry['articleId'] !== 'string' || typeof entry['title'] !== 'string') return null;
    return {
        articleId: entry['articleId'],
        title: entry['title'],
        link: typeof entry['link'] === 'string' ? entry['link'] : undefined,
        feedId: typeof entry['feedId'] === 'string' ? entry['feedId'] : '',
        feedTitle: typeof entry['feedTitle'] === 'string' ? entry['feedTitle'] : undefined,
        publishedAt: typeof entry['publishedAt'] === 'number' ? entry['publishedAt'] : 0,
        summary: typeof entry['summary'] === 'string' ? entry['summary'] : undefined,
        origin: entry['origin'] === true,
        newSource: entry['newSource'] === true,
        key: entry['key'] === true,
    };
}

export function parseStoryline(value: unknown): Storyline | null {
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    const clusters = parseTopicClusters({ clusters: [raw['cluster']] });
    const cluster = clusters[0];
    if (!cluster) return null;
    const timeline = Array.isArray(raw['timeline'])
        ? raw['timeline'].flatMap((item) => {
              const parsed = parseStorylineEntry(item);
              return parsed ? [parsed] : [];
          })
        : [];
    const standsRaw = raw['standsNow'] as Record<string, unknown> | null;
    const recentRaw = Array.isArray(standsRaw?.['recent']) ? standsRaw['recent'] : [];
    const recent: StorylineRecent[] = recentRaw.flatMap((item) => {
        if (typeof item !== 'object' || item === null) return [];
        const row = item as Record<string, unknown>;
        if (typeof row['articleId'] !== 'string' || typeof row['title'] !== 'string') return [];
        return [
            {
                articleId: row['articleId'],
                title: row['title'],
                link: typeof row['link'] === 'string' ? row['link'] : undefined,
                publishedAt: typeof row['publishedAt'] === 'number' ? row['publishedAt'] : 0,
            },
        ];
    });
    return {
        cluster,
        totalMembers: typeof raw['totalMembers'] === 'number' ? raw['totalMembers'] : cluster.memberCount,
        timeline,
        standsNow: standsRaw
            ? {
                  latestAt: typeof standsRaw['latestAt'] === 'number' ? standsRaw['latestAt'] : cluster.lastSeen,
                  sourceCount: typeof standsRaw['sourceCount'] === 'number' ? standsRaw['sourceCount'] : 0,
                  recent,
              }
            : null,
    };
}

/** Full storyline for one learned topic cluster, owned by the current reader. */

export interface PrimerRow {
    articleId: string;
    title: string;
    link?: string | undefined;
    feedTitle?: string | undefined;
    publishedAt: number;
    role: string;
    excerpt?: string | undefined;
}

export interface Primer {
    clusterId: string;
    label: string;
    memberCount: number;
    sourceCount: number;
    generatedAt: number;
    cached: boolean;
    essential: PrimerRow[];
}

function parsePrimerRow(value: unknown): PrimerRow | null {
    if (typeof value !== 'object' || value === null) return null;
    const row = value as Record<string, unknown>;
    if (typeof row['articleId'] !== 'string' || typeof row['title'] !== 'string' || typeof row['role'] !== 'string')
        return null;
    return {
        articleId: row['articleId'],
        title: row['title'],
        link: typeof row['link'] === 'string' ? row['link'] : undefined,
        feedTitle: typeof row['feedTitle'] === 'string' ? row['feedTitle'] : undefined,
        publishedAt: typeof row['publishedAt'] === 'number' ? row['publishedAt'] : 0,
        role: row['role'],
        excerpt: typeof row['excerpt'] === 'string' ? row['excerpt'] : undefined,
    };
}

export function parsePrimer(value: unknown): Primer | null {
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    if (typeof raw['clusterId'] !== 'string' || typeof raw['label'] !== 'string') return null;
    const essential = Array.isArray(raw['essential'])
        ? raw['essential'].flatMap((item) => {
              const parsed = parsePrimerRow(item);
              return parsed ? [parsed] : [];
          })
        : [];
    return {
        clusterId: raw['clusterId'],
        label: raw['label'],
        memberCount: typeof raw['memberCount'] === 'number' ? raw['memberCount'] : 0,
        sourceCount: typeof raw['sourceCount'] === 'number' ? raw['sourceCount'] : 0,
        generatedAt: typeof raw['generatedAt'] === 'number' ? raw['generatedAt'] : 0,
        cached: raw['cached'] === true,
        essential,
    };
}

/** Cached catch-me-up primer for one cluster (M3), rebuilt as it grows. */

export interface SpectrumOutlet {
    feedId: string;
    feedTitle?: string | undefined;
    domain?: string | undefined;
    count: number;
    share: number;
}

export interface SpectrumPiece {
    articleId: string;
    title: string;
    link?: string | undefined;
    feedTitle?: string | undefined;
    domain?: string | undefined;
    publishedAt: number;
    label: string;
    canonicalId?: string | undefined;
}

export interface Spectrum {
    cluster: TopicCluster;
    outlets: SpectrumOutlet[];
    pieces: SpectrumPiece[];
}

function parseSpectrumPiece(value: unknown): SpectrumPiece | null {
    if (typeof value !== 'object' || value === null) return null;
    const piece = value as Record<string, unknown>;
    if (
        typeof piece['articleId'] !== 'string' ||
        typeof piece['title'] !== 'string' ||
        typeof piece['label'] !== 'string'
    )
        return null;
    return {
        articleId: piece['articleId'],
        title: piece['title'],
        link: typeof piece['link'] === 'string' ? piece['link'] : undefined,
        feedTitle: typeof piece['feedTitle'] === 'string' ? piece['feedTitle'] : undefined,
        domain: typeof piece['domain'] === 'string' ? piece['domain'] : undefined,
        publishedAt: typeof piece['publishedAt'] === 'number' ? piece['publishedAt'] : 0,
        label: piece['label'],
        canonicalId: typeof piece['canonicalId'] === 'string' ? piece['canonicalId'] : undefined,
    };
}

export function parseSpectrum(value: unknown): Spectrum | null {
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    const cluster = parseTopicClusters({ clusters: [raw['cluster']] })[0];
    if (!cluster) return null;
    const outletsRaw = Array.isArray(raw['outlets']) ? raw['outlets'] : [];
    const outlets: SpectrumOutlet[] = outletsRaw.flatMap((item) => {
        if (typeof item !== 'object' || item === null) return [];
        const outlet = item as Record<string, unknown>;
        if (typeof outlet['feedId'] !== 'string') return [];
        return [
            {
                feedId: outlet['feedId'],
                feedTitle: typeof outlet['feedTitle'] === 'string' ? outlet['feedTitle'] : undefined,
                domain: typeof outlet['domain'] === 'string' ? outlet['domain'] : undefined,
                count: typeof outlet['count'] === 'number' ? outlet['count'] : 0,
                share: typeof outlet['share'] === 'number' ? outlet['share'] : 0,
            },
        ];
    });
    const pieces = Array.isArray(raw['pieces'])
        ? raw['pieces'].flatMap((item) => {
              const parsed = parseSpectrumPiece(item);
              return parsed ? [parsed] : [];
          })
        : [];
    return { cluster, outlets, pieces };
}

/** Perspective spectrum for one learned topic cluster (M1). */

const DEFAULT_CLUSTER_LIMIT = 20;

/** Learned topic clusters, their members, storylines, primers and spectra. */
export class ClustersApi extends ApiDomain {
    async top(limit = DEFAULT_CLUSTER_LIMIT): Promise<TopicCluster[]> {
        const res = await this.get(`/clusters?limit=${limit}`);
        return parseTopicClusters(res);
    }

    article(articleId: string): Promise<ArticleCluster | null> {
        return this.get(`/articles/${encodeURIComponent(articleId)}/cluster`);
    }

    async members(clusterId: string): Promise<ClusterMember[]> {
        const res = await this.get(`/clusters/${encodeURIComponent(clusterId)}/members`);
        return parseClusterMembers(res);
    }

    async storyline(clusterId: string): Promise<Storyline | null> {
        const res = await this.get(`/clusters/${encodeURIComponent(clusterId)}/storyline`);
        return parseStoryline(res);
    }

    async primer(clusterId: string): Promise<Primer | null> {
        const res = await this.get(`/clusters/${encodeURIComponent(clusterId)}/primer`);
        return parsePrimer(res);
    }

    async spectrum(clusterId: string): Promise<Spectrum | null> {
        const res = await this.get(`/clusters/${encodeURIComponent(clusterId)}/spectrum`);
        return parseSpectrum(res);
    }
}

export const clustersApi = new ClustersApi();
