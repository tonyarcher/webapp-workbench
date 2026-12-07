import { noteShare } from '../../../packages/data/mutations';
import type { Article } from '../../../packages/core/types';

/** OS share sheet for one article; a dismissal or unsupported browser is silent. */
export async function nativeShare(a: Article, link: string): Promise<void> {
    try {
        await navigator.share({ title: a.title, url: link });
        noteShare(a.id, a.title);
    } catch {
        // dismissed or unsupported mid-flight; nothing to report
    }
}
