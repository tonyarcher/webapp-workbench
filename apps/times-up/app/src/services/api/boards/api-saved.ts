import type { SavedArticleSnapshot } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

/** Saved-for-later snapshots: the list is narrow, bodies load per article. */
export class SavedApi extends ApiDomain {
    async list(): Promise<SavedArticleSnapshot[]> {
        const data = await this.get<{ items: SavedArticleSnapshot[] }>('/saved-articles');
        return data.items;
    }

    save(articleId: string): Promise<SavedArticleSnapshot> {
        return this.post('/saved-articles', { articleId });
    }

    unsave(articleId: string): Promise<{ ok: true }> {
        return this.del(`/saved-articles/${encodeURIComponent(articleId)}`);
    }

    async content(articleId: string): Promise<string | null> {
        const data = await this.get<{ content?: string | null }>(
            `/saved-articles/${encodeURIComponent(articleId)}/content`,
        );
        return data.content ?? null;
    }
}

export const savedApi = new SavedApi();
