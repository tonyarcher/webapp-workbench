import { ApiDomain } from '../api-domain';

export interface FacetValue {
    value: string;
    label: string;
    count: number;
}

export interface FacetDimension {
    key: string;
    label: string;
    values: FacetValue[];
}

export interface FacetResponse {
    totalScanned: number;
    truncated: boolean;
    dimensions: FacetDimension[];
}

function parseDimension(value: unknown): FacetDimension | null {
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    if (typeof raw['key'] !== 'string' || typeof raw['label'] !== 'string') return null;
    const rawValues = Array.isArray(raw['values']) ? raw['values'] : [];
    const values: FacetValue[] = rawValues.flatMap((item) => {
        if (typeof item !== 'object' || item === null) return [];
        const entry = item as Record<string, unknown>;
        if (typeof entry['value'] !== 'string' || typeof entry['label'] !== 'string') return [];
        return [
            {
                value: entry['value'],
                label: entry['label'],
                count: typeof entry['count'] === 'number' ? entry['count'] : 0,
            },
        ];
    });
    return { key: raw['key'], label: raw['label'], values };
}

export function parseFacetResponse(value: unknown): FacetResponse | null {
    if (typeof value !== 'object' || value === null) return null;
    const raw = value as Record<string, unknown>;
    if (!Array.isArray(raw['dimensions'])) return null;
    return {
        totalScanned: typeof raw['totalScanned'] === 'number' ? raw['totalScanned'] : 0,
        truncated: raw['truncated'] === true,
        dimensions: raw['dimensions'].flatMap((dim) => {
            const parsed = parseDimension(dim);
            return parsed ? [parsed] : [];
        }),
    };
}

/** Facet counts for a free-text query over the reader's whole library. */
export class FacetsApi extends ApiDomain {
    async facets(query: string): Promise<FacetResponse | null> {
        const res = await this.get(`/articles/facets?q=${encodeURIComponent(query)}`);
        return parseFacetResponse(res);
    }
}

export const facetsApi = new FacetsApi();
