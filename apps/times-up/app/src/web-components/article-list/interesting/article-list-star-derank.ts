import { noteDerank } from '../../../packages/data/mutations';
import { groupIsStarred } from '../../../services/feeds/article-dedup';
import { isDeranked } from '../../../services/interests/interesting-settings';
import { toggleStarAction } from '../interaction/article-list-actions';
import type { Article } from '../../../packages/core/types';

/** The star ⇄ "not interesting" exclusivity, applied on both write paths. */
export interface StarDerankHost {
    items: Article[];
    requestUpdate(): void;
}

export async function onStarAction(host: StarDerankHost, e: Event, article: Article): Promise<void> {
    e.stopPropagation();
    if (!groupIsStarred(article)) {
        // Starring clears a "not interesting" mark.
        noteDerank(article.id, article.title, false);
    }
    await toggleStarAction(host as never, article);
}

export function onToggleDerankAction(host: StarDerankHost, e: Event): void {
    const { id, title } = (e as CustomEvent<{ id: string; title: string }>).detail;
    const next = !isDeranked(id);
    noteDerank(id, title, next);
    if (next) clearStarOnDerank(host, id);
    host.requestUpdate();
}

/** Deranking clears a star. */
function clearStarOnDerank(host: StarDerankHost, id: string): void {
    let item = host.items.find((a) => a.id === id);
    if (!item) {
        for (const a of host.items) {
            const dup = a.duplicates?.find((d) => d.id === id);
            if (dup) {
                item = dup;
                break;
            }
        }
    }
    if (item?.starred) {
        void toggleStarAction(host as never, item);
    }
}
