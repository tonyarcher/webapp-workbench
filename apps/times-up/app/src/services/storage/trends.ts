import { USAGE_FEATURES, type UsageFeature } from './usage';

export interface UsageTrendRow {
    feature: UsageFeature;
    count: number;
}

export interface UsageTrends {
    from: string;
    to: string;
    rows: UsageTrendRow[];
}

/** Validate a server trends payload; unknown features and bad counts are dropped. */
export function parseTrends(row: unknown): UsageTrends | null {
    if (!row || typeof row !== 'object') return null;
    const r = row as Record<string, unknown>;
    if (typeof r['from'] !== 'string' || typeof r['to'] !== 'string' || !Array.isArray(r['rows'])) return null;
    const rows: UsageTrendRow[] = [];
    for (const entry of r['rows'] as Array<Record<string, unknown>>) {
        const feature = entry?.['feature'];
        const count = entry?.['count'];
        if (
            typeof feature === 'string' &&
            (USAGE_FEATURES as readonly string[]).includes(feature) &&
            typeof count === 'number' &&
            Number.isFinite(count) &&
            count > 0
        ) {
            rows.push({ feature: feature as UsageFeature, count });
        }
    }
    return { from: r['from'], to: r['to'], rows };
}
