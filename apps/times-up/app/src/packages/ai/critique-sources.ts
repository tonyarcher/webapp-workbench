/**
 * Where the article critique gets its supporting arguments.
 * Model knowledge is always available. A web search provider is the intended
 * next source, so the registry exists now but the search entry stays
 * unavailable (and unregistered) until a real provider is configured.
 */

export type CritiqueSourceId = 'model' | 'web-search';

export interface CritiqueSource {
    id: CritiqueSourceId;
    label: string;
    /** True when this source can actually supply material right now. */
    available(): Promise<boolean>;
}

export const CRITIQUE_SOURCE_ORDER: readonly CritiqueSourceId[] = ['model', 'web-search'];

const modelSource: CritiqueSource = {
    id: 'model',
    label: 'Model knowledge',
    available: async () => true,
};

const webSearchSource: CritiqueSource = {
    id: 'web-search',
    label: 'Web search',
    // No free search provider exists yet. A future provider registers itself
    // with registerCritiqueSource and answers true here.
    available: async () => false,
};

const registered = new Map<CritiqueSourceId, CritiqueSource>([
    ['model', modelSource],
    ['web-search', webSearchSource],
]);

/** Replaces a placeholder with a real provider (for example a web search). */
export function registerCritiqueSource(source: CritiqueSource): void {
    registered.set(source.id, source);
}

/** The sources that can supply material now, in priority order. */
export async function availableCritiqueSources(): Promise<CritiqueSource[]> {
    const sources: CritiqueSource[] = [];
    for (const id of CRITIQUE_SOURCE_ORDER) {
        const source = registered.get(id);
        if (source && (await source.available())) sources.push(source);
    }
    return sources;
}
