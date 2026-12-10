import { ApiDomain } from '../api-domain';

export interface EntityIndexEntry {
    key: string;
    kind: string;
    label: string;
    mentionCount: number;
    sourceCount: number;
    firstSeen: number;
    lastSeen: number;
    muted?: boolean | undefined;
}

export interface DossierArticle {
    articleId: string;
    title: string;
    link?: string | undefined;
    feedTitle?: string | undefined;
    publishedAt: number;
}

export interface RelatedEntity {
    key: string;
    kind: string;
    label: string;
    count: number;
}

export interface Dossier {
    key: string;
    kind: string;
    label: string;
    mentionCount: number;
    sourceCount: number;
    firstSeen: number;
    lastSeen: number;
    muted: boolean;
    keyStories: DossierArticle[];
    recentMentions: DossierArticle[];
    mentionsByMonth: Array<{ month: string; count: number }>;
    related: RelatedEntity[];
    openQuestions: string[];
}

function num(value: unknown): number {
    return typeof value === 'number' ? value : 0;
}

function parseIndexEntry(value: unknown): EntityIndexEntry | null {
    if (typeof value !== 'object' || value === null) return null;
    const row = value as Record<string, unknown>;
    if (typeof row['key'] !== 'string' || typeof row['label'] !== 'string') return null;
    return {
        key: row['key'],
        kind: typeof row['kind'] === 'string' ? row['kind'] : '',
        label: row['label'],
        mentionCount: num(row['mentionCount']),
        sourceCount: num(row['sourceCount']),
        firstSeen: num(row['firstSeen']),
        lastSeen: num(row['lastSeen']),
        muted: row['muted'] === true,
    };
}

export function parseEntitiesIndex(value: unknown): EntityIndexEntry[] {
    const items = (value as { entities?: unknown } | null)?.entities;
    if (!Array.isArray(items)) return [];
    return items.flatMap((item) => {
        const parsed = parseIndexEntry(item);
        return parsed ? [parsed] : [];
    });
}

function parseDossierArticle(value: unknown): DossierArticle | null {
    if (typeof value !== 'object' || value === null) return null;
    const row = value as Record<string, unknown>;
    if (typeof row['articleId'] !== 'string' || typeof row['title'] !== 'string') return null;
    return {
        articleId: row['articleId'],
        title: row['title'],
        link: typeof row['link'] === 'string' ? row['link'] : undefined,
        feedTitle: typeof row['feedTitle'] === 'string' ? row['feedTitle'] : undefined,
        publishedAt: num(row['publishedAt']),
    };
}

function parseArticleList(value: unknown): DossierArticle[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
        const parsed = parseDossierArticle(item);
        return parsed ? [parsed] : [];
    });
}

export function parseDossier(value: unknown): Dossier | null {
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    if (typeof raw['key'] !== 'string' || typeof raw['label'] !== 'string') return null;
    const months = Array.isArray(raw['mentionsByMonth']) ? raw['mentionsByMonth'] : [];
    const related = Array.isArray(raw['related']) ? raw['related'] : [];
    return {
        key: raw['key'],
        kind: typeof raw['kind'] === 'string' ? raw['kind'] : '',
        label: raw['label'],
        mentionCount: num(raw['mentionCount']),
        sourceCount: num(raw['sourceCount']),
        firstSeen: num(raw['firstSeen']),
        lastSeen: num(raw['lastSeen']),
        muted: raw['muted'] === true,
        keyStories: parseArticleList(raw['keyStories']),
        recentMentions: parseArticleList(raw['recentMentions']),
        mentionsByMonth: months.flatMap((item) => {
            if (typeof item !== 'object' || item === null) return [];
            const row = item as Record<string, unknown>;
            return typeof row['month'] === 'string' ? [{ month: row['month'], count: num(row['count']) }] : [];
        }),
        related: related.flatMap((item) => {
            if (typeof item !== 'object' || item === null) return [];
            const row = item as Record<string, unknown>;
            if (typeof row['key'] !== 'string' || typeof row['label'] !== 'string') return [];
            return [
                {
                    key: row['key'],
                    kind: typeof row['kind'] === 'string' ? row['kind'] : '',
                    label: row['label'],
                    count: num(row['count']),
                },
            ];
        }),
        openQuestions: Array.isArray(raw['openQuestions'])
            ? raw['openQuestions'].filter((q): q is string => typeof q === 'string')
            : [],
    };
}

/** Entity index and dossiers compiled from the reader's own library. */
export class EntitiesApi extends ApiDomain {
    async index(limit = 50): Promise<EntityIndexEntry[]> {
        const res = await this.get(`/entities?limit=${limit}`);
        return parseEntitiesIndex(res);
    }

    async dossier(key: string): Promise<Dossier | null> {
        const res = await this.get(`/entities/${encodeURIComponent(key)}`);
        return parseDossier(res);
    }

    mute(key: string): Promise<EntityMuteResult> {
        return this.post(`/entities/${encodeURIComponent(key)}/mute`);
    }

    forget(key: string): Promise<EntityMuteResult> {
        return this.post(`/entities/${encodeURIComponent(key)}/forget`);
    }

    async unmute(key: string): Promise<void> {
        await this.del(`/entities/${encodeURIComponent(key)}/mute`);
    }
}

export interface EntityMuteResult {
    entityKey: string;
    muted: boolean;
    forgotten: boolean;
}

export const entitiesApi = new EntitiesApi();
