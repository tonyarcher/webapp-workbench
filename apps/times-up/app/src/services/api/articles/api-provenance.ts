import { ApiDomain } from '../api-domain';

/** One verbatim evidence slice; the id is stable across re-extractions. */
export interface EvidenceItem {
    id: string;
    articleId: string;
    kind: string;
    text: string;
}

/** The row the evidence rests on, including P12 connector provenance. */
export interface ProvenanceSource {
    articleId: string;
    feedId: string;
    feedTitle: string;
    sourceKind: string | null;
    connectorId: string | null;
    connectorVersion: string | null;
    fetchMode: string | null;
    canonicalUrl: string | null;
    sourceUrl: string | null;
    fetchedAt: number;
}

export interface LinkedEntity {
    key: string;
    kind: string;
    label: string;
}

export interface ArticleProvenance {
    articleId: string;
    source: ProvenanceSource;
    quotes: EvidenceItem[];
    figures: EvidenceItem[];
    entities: LinkedEntity[];
    otherSources: ProvenanceSource[];
}

/** Narrow provenance read for the open article. Never fetches a body. */
export class ProvenanceApi extends ApiDomain {
    async article(articleId: string): Promise<ArticleProvenance | null> {
        const res = await this.get<ArticleProvenance>(`/articles/${encodeURIComponent(articleId)}/provenance`);
        return typeof res?.articleId === 'string' ? res : null;
    }
}

export const provenanceApi = new ProvenanceApi();
