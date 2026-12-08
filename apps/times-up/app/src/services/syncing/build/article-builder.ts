import { firstImageUrl } from '../../content/image';
import { affinityBoostScore, contentEngagement, hotScore, normalizeLink } from '../../discover/ranking';
import { domainOf } from '../../url';
import type { Article, ParsedItem } from '../../../packages/core/types';

function contentWithMedia(
    content: string | undefined,
    media: string | undefined,
    link: string | undefined,
): string | undefined {
    if (media && firstImageUrl(content, link) !== media) return `<img src="${media}" alt="">` + (content ?? '');
    return content;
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

export function engagementFor(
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
 * Assembles one Article from a parsed item in stages. `withMedia()` derives
 * the stored content and normalized link; `build()` (which applies the media
 * stage when skipped) joins the pure id/body/score helpers above.
 */
export class ArticleBuilder {
    private readonly feedId: string;
    private readonly item: ParsedItem;
    private readonly popularity: number;
    private readonly engagement: number;
    private content: string | undefined;
    private normLink: string | undefined;
    private mediaApplied = false;

    constructor(feedId: string, item: ParsedItem, popularity: number, engagement: number) {
        this.feedId = feedId;
        this.item = item;
        this.popularity = popularity;
        this.engagement = engagement;
    }

    withMedia(): this {
        this.normLink = this.item.link ? normalizeLink(this.item.link) : undefined;
        this.content = contentWithMedia(this.item.content, this.item.media, this.item.link);
        this.mediaApplied = true;
        return this;
    }

    build(): Article {
        if (!this.mediaApplied) this.withMedia();
        const article: Article = {
            ...articleIds(this.feedId, this.item),
            ...articleBody(this.item, this.normLink, this.content),
            ...articleScores(this.popularity, this.engagement, this.item.published),
        };
        return article;
    }
}
