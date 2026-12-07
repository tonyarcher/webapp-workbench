import { type BumpSpec, getMetaMany, ingestArticlesTx, queryArticlesByLink } from '../../db/db';
import { authEpoch, hasSession } from '../auth';
import { firstImageUrl } from '../content/image';
import {
    affinityBoostScore,
    contentEngagement,
    hotScore,
    normalizeLink,
    popularityScore,
    velocityBonus,
} from '../discover/ranking';
import { domainOf } from '../url';
import type { Article, Feed, ParsedFeed, ParsedItem } from '../../packages/core/types';

function withMedia(
    content: string | undefined,
    media: string | undefined,
    link: string | undefined,
): string | undefined {
    if (media && firstImageUrl(content, link) !== media) return `<img src="${media}" alt="">` + (content ?? '');
    return content;
}

function buildArticle(feedId: string, item: ParsedItem, popularity: number, engagement: number): Article {
    const normLink = item.link ? normalizeLink(item.link) : undefined;
    const content = withMedia(item.content, item.media, item.link);
    return assembleArticle({ feedId, item, popularity, engagement, normLink, content });
}

interface ArticleParts {
    feedId: string;
    item: ParsedItem;
    popularity: number;
    engagement: number;
    normLink: string | undefined;
    content: string | undefined;
}

function assembleArticle(parts: ArticleParts): Article {
    const { feedId, item, popularity, engagement, normLink, content } = parts;
    return {
        ...articleIds(feedId, item),
        ...articleBody(item, normLink, content),
        ...articleScores(popularity, engagement, item.published),
    };
}

function articleIds(feedId: string, item: ParsedItem): Pick<Article, 'id' | 'feedId' | 'guid'> {
    return { id: `${feedId}:${item.guid}`, feedId, guid: item.guid };
}

function articleBody(
    item: ParsedItem,
    normLink: string | undefined,
    content: string | undefined,
): Omit<Article, 'id' | 'feedId' | 'guid' | 'popularity' | 'engagement' | 'hot' | 'fetchedAt' | 'read' | 'starred'> {
    return {
        title: item.title,
        link: item.link,
        author: item.author,
        summary: item.summary,
        content,
        comments: item.comments,
        published: item.published,
        normLink,
    };
}

function articleScores(
    popularity: number,
    engagement: number,
    published: number,
): Pick<Article, 'popularity' | 'engagement' | 'hot' | 'fetchedAt' | 'read' | 'starred'> {
    return {
        popularity,
        engagement,
        hot: hotScore(popularity, engagement, published),
        fetchedAt: Date.now(),
        read: 0,
        starred: false,
    };
}

function engagementFor(
    item: {
        title: string;
        content?: string | undefined;
        summary?: string | undefined;
        author?: string | undefined;
        link?: string | undefined;
        media?: string | undefined;
    },
    feedAffinity: number,
    affMap: Map<string, number>,
    velocity: number,
): number {
    const domain = item.link ? domainOf(item.link) : '';
    const domainAffinity = domain ? (affMap.get(`aff:domain:${domain}`) ?? 0) : 0;
    const authorAffinity = item.author ? (affMap.get(`aff:author:${item.author.toLowerCase()}`) ?? 0) : 0;
    const affinity = affinityBoostScore(feedAffinity + domainAffinity + authorAffinity);
    return contentEngagement(item) + affinity + velocity;
}

/**
 * Upsert a parsed feed into IndexedDB, computing the popularity signals:
 *   - syndication: how many distinct subscribed feeds carry the same canonical link
 *   - comments: comment count reported by the feed itself
 *   - engagement: content/structure proxy + reading affinity + syndication velocity
 * Existing copies of the same story only get their popularity bumped when this
 * sync actually inserted a new copy (i.e. syndication grew), so repeated
 * refreshes don't inflate scores without bound. All storage happens in a
 * single db-layer transaction (see ingestArticlesTx).
 */
function collectHostsAuthors(items: ParsedItem[]): { hosts: Set<string>; authors: Set<string> } {
    const hosts = new Set<string>();
    const authors = new Set<string>();
    for (const item of items) {
        if (item.link) {
            const host = domainOf(item.link);
            if (host) hosts.add(host);
        }
        if (item.author) authors.add(item.author.toLowerCase());
    }
    return { hosts, authors };
}

function collectLinks(items: ParsedItem[]): Set<string> {
    return new Set(
        items.map((it) => (it.link ? normalizeLink(it.link) : undefined)).filter((l): l is string => Boolean(l)),
    );
}

async function buildLinkInfo(
    links: Set<string>,
    feedId: string,
): Promise<Map<string, { matches: Article[]; otherFeeds: number; minPublished: number | undefined }>> {
    const m = new Map<string, { matches: Article[]; otherFeeds: number; minPublished: number | undefined }>();
    for (const link of links) {
        const matches = await queryArticlesByLink(link);
        const feeds = new Set(matches.map((x) => x.feedId));
        feeds.delete(feedId);
        let minPublished: number | undefined;
        for (const mm of matches)
            if (mm.published < (minPublished ?? Number.POSITIVE_INFINITY)) minPublished = mm.published;
        m.set(link, { matches, otherFeeds: feeds.size, minPublished });
    }
    return m;
}

function buildMetaKeys(
    feed: Feed,
    hosts: Set<string>,
    authors: Set<string>,
    linkInfo: Map<string, { matches: Article[] }>,
): string[] {
    const keys = [`aff:feed:${feed.id}`];
    for (const h of hosts) keys.push(`aff:domain:${h}`);
    for (const a of authors) keys.push(`aff:author:${a}`);
    for (const info of linkInfo.values())
        for (const other of info.matches) {
            keys.push(`aff:feed:${other.feedId}`);
            const host = domainOf(other.link);
            if (host) keys.push(`aff:domain:${host}`);
            if (other.author) keys.push(`aff:author:${other.author.toLowerCase()}`);
        }
    return keys;
}

function bumpsFor(
    itemInfo: { matches: Article[]; otherFeeds: number; minPublished: number | undefined },
    affMap: Map<string, number>,
    feedId: string,
): Map<string, BumpSpec> {
    const velocity = velocityBonus(
        itemInfo.otherFeeds,
        itemInfo.minPublished !== undefined ? Date.now() - itemInfo.minPublished : undefined,
    );
    const out = new Map<string, BumpSpec>();
    for (const other of itemInfo.matches) {
        if (other.feedId === feedId) continue;
        const otherAffinity = affMap.get(`aff:feed:${other.feedId}`) ?? 0;
        const dAff = other.link ? (affMap.get(`aff:domain:${domainOf(other.link)}`) ?? 0) : 0;
        const aAff = other.author ? (affMap.get(`aff:author:${other.author.toLowerCase()}`) ?? 0) : 0;
        out.set(other.id, { id: other.id, affinityBoost: affinityBoostScore(otherAffinity + dAff + aAff), velocity });
    }
    return out;
}

function itemMetrics(
    item: ParsedItem,
    linkInfo: Map<string, { matches: Article[]; otherFeeds: number; minPublished: number | undefined }>,
    now: number,
): {
    normLink: string | undefined;
    info: { matches: Article[]; otherFeeds: number; minPublished: number | undefined } | undefined;
    popularity: number;
    velocity: number;
} {
    const normLink = item.link ? normalizeLink(item.link) : undefined;
    const info = normLink ? linkInfo.get(normLink) : undefined;
    const otherFeeds = info?.otherFeeds ?? 0;
    const popularity = popularityScore(otherFeeds + 1, item.comments ?? 0);
    const velocity = normLink
        ? velocityBonus(otherFeeds, info?.minPublished !== undefined ? now - info.minPublished : undefined)
        : 0;
    return { normLink, info, popularity, velocity };
}

function mergeBumps(
    bumpsByLink: Map<string, Map<string, BumpSpec>>,
    normLink: string,
    specs: Map<string, BumpSpec>,
): void {
    let existing = bumpsByLink.get(normLink);
    if (!existing) {
        existing = new Map<string, BumpSpec>();
        bumpsByLink.set(normLink, existing);
    }
    for (const [k, v] of specs) if (!existing.has(k)) existing.set(k, v);
}

export type YieldNow = () => Promise<void>;

/** Yield to the main thread every N built items so ingest stays under long-task budgets. */
export const INGEST_YIELD_EVERY = 100;

export function yieldToMain(): Promise<void> {
    const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
    if (typeof scheduler?.yield === 'function') return scheduler.yield();
    return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function buildItemsAndBumps(
    parsed: ParsedFeed,
    feed: Feed,
    linkInfo: Map<string, { matches: Article[]; otherFeeds: number; minPublished: number | undefined }>,
    affMap: Map<string, number>,
    feedAffinity: number,
    now: number,
    yieldNow: YieldNow = yieldToMain,
): Promise<{ items: Article[]; bumpsByLink: Map<string, Map<string, BumpSpec>> }> {
    const items: Article[] = [];
    const bumpsByLink = new Map<string, Map<string, BumpSpec>>();
    let sinceYield = 0;
    for (const item of parsed.items) {
        const { normLink, info, popularity, velocity } = itemMetrics(item, linkInfo, now);
        items.push(buildArticle(feed.id, item, popularity, engagementFor(item, feedAffinity, affMap, velocity)));
        if (normLink && info && info.otherFeeds > 0) {
            mergeBumps(bumpsByLink, normLink, bumpsFor(info, affMap, feed.id));
        }
        sinceYield++;
        if (sinceYield >= INGEST_YIELD_EVERY) {
            sinceYield = 0;
            await yieldNow();
        }
    }
    return { items, bumpsByLink };
}

/** True when a browser session ended after the given epoch started. */
function sessionEnded(startEpoch: number): boolean {
    // No browser storage (node smoke tests): there are no sessions to guard.
    if (typeof localStorage === 'undefined') return false;
    return startEpoch !== authEpoch() || !hasSession();
}

export async function ingestFeed(
    feed: Feed,
    parsed: ParsedFeed,
    feedPatch: Feed,
    createIfMissing: boolean,
    epoch: number = authEpoch(),
): Promise<{ inserted: number; unread: number }> {
    const { hosts, authors } = collectHostsAuthors(parsed.items);
    const links = collectLinks(parsed.items);
    const linkInfo = await buildLinkInfo(links, feed.id);
    const affMap = await getMetaMany(buildMetaKeys(feed, hosts, authors, linkInfo));
    const feedAffinity = affMap.get(`aff:feed:${feed.id}`) ?? 0;
    const { items, bumpsByLink } = await buildItemsAndBumps(parsed, feed, linkInfo, affMap, feedAffinity, Date.now());
    // A sign-out (or account switch) mid-sync must not write another
    // session's rows into the fresh database.
    if (sessionEnded(epoch)) return { inserted: 0, unread: 0 };
    return ingestArticlesTx(items, bumpsByLink, feedPatch, createIfMissing);
}
