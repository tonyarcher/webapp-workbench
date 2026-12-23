import type { Article } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

/** One aggregate ask: the server ranks every folder and returns its section. */
export interface HomeRequest {
    mode?: 'today' | 'interesting' | undefined;
    perFolder?: number | undefined;
    candidateLimit?: number | undefined;
    unreadOnly?: boolean | undefined;
    since?: number | undefined;
    excludedFolderIds?: string[] | undefined;
    wordMap?: Record<string, number> | undefined;
    strictness?: number | undefined;
    strictnessByFolder?: Record<string, number> | undefined;
    interestingFirst?: boolean | undefined;
}

export interface HomeSection {
    folderId: string;
    title: string;
    matched: number;
    articles: Article[];
}

export interface HomeResponse {
    generatedAt: number;
    sections: HomeSection[];
}

/** Aggregate home sections: one request replaces the per-folder fan-out. */
export class HomeApi extends ApiDomain {
    sections(body: HomeRequest): Promise<HomeResponse> {
        return this.post('/articles/home', body);
    }
}

export const homeApi = new HomeApi();
