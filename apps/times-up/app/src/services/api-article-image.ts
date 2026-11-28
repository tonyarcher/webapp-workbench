import { apiFetch } from './api-client';

/** Ask the API for the image the publisher advertises on the article page. */
export async function fetchArticleImage(articleId: string): Promise<string | undefined> {
    const json = (await apiFetch(`/articles/${encodeURIComponent(articleId)}/image`, {
        method: 'POST',
    })) as { image?: unknown };
    const image = json?.image;
    if (typeof image !== 'string') return undefined;
    return /^https?:\/\//i.test(image) ? image : undefined;
}
