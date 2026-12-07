import { ApiDomain } from '../api-domain';

export interface NumberHit {
    evidenceId: string;
    articleId: string;
    title: string;
    link?: string | undefined;
    feedTitle?: string | undefined;
    publishedAt: number;
    raw: string;
    value: number;
    unit: string;
    sentence: string;
}

export interface DisagreementValue {
    value: number;
    articleIds: string[];
    feedTitles: string[];
}

export interface Disagreement {
    clusterId: string;
    label: string;
    unit: string;
    values: DisagreementValue[];
}

export interface NumbersResponse {
    numbers: NumberHit[];
    disagreements: Disagreement[];
}

function strings(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function parseHit(value: unknown): NumberHit | null {
    if (typeof value !== 'object' || value === null) return null;
    const row = value as Record<string, unknown>;
    if (
        typeof row['evidenceId'] !== 'string' ||
        typeof row['articleId'] !== 'string' ||
        typeof row['title'] !== 'string'
    )
        return null;
    return {
        evidenceId: row['evidenceId'],
        articleId: row['articleId'],
        title: row['title'],
        link: typeof row['link'] === 'string' ? row['link'] : undefined,
        feedTitle: typeof row['feedTitle'] === 'string' ? row['feedTitle'] : undefined,
        publishedAt: typeof row['publishedAt'] === 'number' ? row['publishedAt'] : 0,
        raw: typeof row['raw'] === 'string' ? row['raw'] : '',
        value: typeof row['value'] === 'number' ? row['value'] : 0,
        unit: typeof row['unit'] === 'string' ? row['unit'] : '',
        sentence: typeof row['sentence'] === 'string' ? row['sentence'] : '',
    };
}

function parseDisagreement(value: unknown): Disagreement | null {
    if (typeof value !== 'object' || value === null) return null;
    const row = value as Record<string, unknown>;
    if (typeof row['clusterId'] !== 'string' || typeof row['label'] !== 'string' || typeof row['unit'] !== 'string')
        return null;
    const valuesRaw = Array.isArray(row['values']) ? row['values'] : [];
    const values: DisagreementValue[] = valuesRaw.flatMap((item) => {
        if (typeof item !== 'object' || item === null) return [];
        const entry = item as Record<string, unknown>;
        if (typeof entry['value'] !== 'number') return [];
        return [
            {
                value: entry['value'],
                articleIds: strings(entry['articleIds']),
                feedTitles: strings(entry['feedTitles']),
            },
        ];
    });
    return { clusterId: row['clusterId'], label: row['label'], unit: row['unit'], values };
}

export function parseNumbersResponse(value: unknown): NumbersResponse | null {
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    if (!Array.isArray(raw['numbers']) || !Array.isArray(raw['disagreements'])) return null;
    return {
        numbers: raw['numbers'].flatMap((item) => {
            const parsed = parseHit(item);
            return parsed ? [parsed] : [];
        }),
        disagreements: raw['disagreements'].flatMap((item) => {
            const parsed = parseDisagreement(item);
            return parsed ? [parsed] : [];
        }),
    };
}

const DEFAULT_WINDOW_HOURS = 72;
const DEFAULT_LIMIT = 50;

/** Recent parsed figures + per-cluster value disagreements (M5). */
export class NumbersApi extends ApiDomain {
    async recent(hours = DEFAULT_WINDOW_HOURS, limit = DEFAULT_LIMIT): Promise<NumbersResponse | null> {
        const res = await this.get(`/numbers?hours=${hours}&limit=${limit}`);
        return parseNumbersResponse(res);
    }
}

export const numbersApi = new NumbersApi();
