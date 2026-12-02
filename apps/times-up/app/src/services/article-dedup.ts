import type { Article } from '../types';

/**
 * Group near-identical stories by normalized link. Articles without a normLink
 * stay alone. Each group becomes one canonical row with its other members
 * attached as `duplicates`, so the list shows "covered by N feeds" while the
 * per-member open/read state survives.
 */

export interface DedupGroup {
    canonical: Article;
    members: Article[];
}

/** True when a normLink can identify a shared story across feeds. */
export function isDedupLink(normLink: string | undefined | null): normLink is string {
    return typeof normLink === 'string' && normLink.length > 0;
}

/**
 * Pick the representative article for a same-story group. Prefer the one with
 * an image, then higher hot score, then newer publish time, then stable id so
 * the choice is deterministic.
 */
export function pickCanonical(articles: readonly Article[]): Article {
    let best = articles[0]!;
    for (let i = 1; i < articles.length; i += 1) {
        const a = articles[i]!;
        if (betterCanonical(a, best)) best = a;
    }
    return best;
}

function betterCanonical(a: Article, b: Article): boolean {
    if (a.hot !== b.hot) return a.hot > b.hot;
    if (a.published !== b.published) return a.published > b.published;
    return a.id < b.id;
}

/**
 * Group articles sharing a normLink, preserving first-seen group order.
 * Singletons and articles without normLink pass through as one-member groups.
 */
export function groupByNormLink(articles: readonly Article[]): DedupGroup[] {
    const groups = new Map<string, Article[]>();
    const order: string[] = [];
    const singles: Article[] = [];
    for (const article of articles) {
        const key = isDedupLink(article.normLink) ? article.normLink : null;
        if (key === null) {
            singles.push(article);
            continue;
        }
        const existing = groups.get(key);
        if (existing) {
            existing.push(article);
        } else {
            groups.set(key, [article]);
            order.push(key);
        }
    }
    const out: DedupGroup[] = [];
    // Interleave grouped and singleton articles by their first appearance.
    const groupByFirstId = new Map<string, DedupGroup>();
    for (const key of order) {
        const members = groups.get(key)!;
        const canonical = pickCanonical(members);
        groupByFirstId.set(members[0]!.id, { canonical, members });
    }
    const emittedGroups = new Set<string>();
    for (const article of articles) {
        const key = isDedupLink(article.normLink) ? article.normLink : null;
        if (key === null) {
            out.push({ canonical: article, members: [article] });
            continue;
        }
        if (emittedGroups.has(key)) continue;
        emittedGroups.add(key);
        out.push(groupByFirstId.get(groups.get(key)![0]!.id)!);
    }
    return out;
}

/**
 * Flatten groups into display rows. The canonical carries `duplicates` (other
 * members, canonical excluded) so renderers can show coverage and per-member
 * open. A group with one member has no duplicates field.
 */
function flattenMembers(articles: readonly Article[]): Article[] {
    const seen = new Set<string>();
    const out: Article[] = [];
    for (const a of articles) {
        if (!seen.has(a.id)) {
            seen.add(a.id);
            out.push(a);
        }
        for (const d of a.duplicates ?? []) {
            if (!seen.has(d.id)) {
                seen.add(d.id);
                out.push(d);
            }
        }
    }
    return out;
}

export function dedupArticles(articles: readonly Article[]): Article[] {
    return groupByNormLink(flattenMembers(articles)).map(({ canonical, members }) => {
        if (members.length === 1) {
            if (canonical.duplicates) {
                const { duplicates: _d, ...rest } = canonical;
                return rest as Article;
            }
            return canonical;
        }
        const duplicates = members.filter((m) => m.id !== canonical.id);
        return { ...canonical, duplicates };
    });
}

/** Total number of feeds/stories represented by a display row. */
export function coverageCount(article: Article): number {
    return 1 + (article.duplicates?.length ?? 0);
}

/** True when any member of the group is unread. */
export function groupIsUnread(article: Article): boolean {
    if (article.read === 0) return true;
    return article.duplicates?.some((d) => d.read === 0) ?? false;
}

/** True when any member of the group is starred. */
export function groupIsStarred(article: Article): boolean {
    if (article.starred) return true;
    return article.duplicates?.some((d) => d.starred) ?? false;
}

/** All members of a display row, canonical first. */
export function groupMembers(article: Article): Article[] {
    return [article, ...(article.duplicates ?? [])];
}

function withGroupFlags(a: Article): Article {
    return a;
}

/**
 * Update a member inside a grouped display list by id. The member may be the
 * canonical or a duplicate; the canonical's duplicate list is kept in sync.
 */
export function updateGroupMember(articles: Article[], id: string, patch: Partial<Article>): Article[] {
    let changed = false;
    const next = articles.map((article) => {
        if (article.id === id) {
            changed = true;
            return withGroupFlags({ ...article, ...patch });
        }
        const dups = article.duplicates;
        if (!dups) return article;
        const idx = dups.findIndex((d) => d.id === id);
        if (idx === -1) return article;
        changed = true;
        const nextDups = dups.slice();
        nextDups[idx] = { ...nextDups[idx]!, ...patch };
        return withGroupFlags({ ...article, duplicates: nextDups });
    });
    return changed ? next : articles;
}

/** Find an article by id across canonicals and their duplicates. */
export function findInGroups(articles: readonly Article[], id: string): Article | undefined {
    for (const article of articles) {
        if (article.id === id) return article;
        const dup = article.duplicates?.find((d) => d.id === id);
        if (dup) return dup;
    }
    return undefined;
}
