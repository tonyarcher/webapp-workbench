import type { Article } from '../../packages/core/types';
import { stripTags } from '../../packages/util/text';

/** Keep the on-device prompt small: the model has a bounded context window. */
export const MAX_ASK_SOURCES = 20;
export const MAX_SOURCE_CHARS = 600;

export type AskProviderChoice = 'chrome' | 'server' | 'none';

/** Which provider should answer: on-device Chrome first, then an enabled server. */
export function chooseAskProvider(chromeAvailable: boolean, serverEnabled: boolean): AskProviderChoice {
    if (chromeAvailable) return 'chrome';
    if (serverEnabled) return 'server';
    return 'none';
}

/** One numbered source the on-device model may cite as [n]. */
export interface AskSource {
    index: number;
    articleId: string;
    title: string;
    link?: string | undefined;
    feedTitle?: string | undefined;
    publishedAt: number;
    text: string;
}

export const ASK_SYSTEM_PROMPT =
    "You answer questions about the reader's own saved articles. Use ONLY the numbered sources in the prompt. " +
    'Do not use outside knowledge. Cite every claim with the source number in square brackets, like [1]. ' +
    'If the sources do not contain the answer, say so plainly instead of guessing.';

function truncate(text: string, max: number): string {
    return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Plain-text source body: tags removed, whitespace collapsed, and capped. */
export function sourceText(article: Article): string {
    const raw = stripTags(article.content ?? article.summary ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    return truncate(raw, MAX_SOURCE_CHARS);
}

export function toAskSources(
    articles: readonly Article[],
    feedTitleById: ReadonlyMap<string, string>,
    limit = MAX_ASK_SOURCES,
): AskSource[] {
    const sources: AskSource[] = [];
    for (const article of articles) {
        if (sources.length >= limit) break;
        const text = sourceText(article);
        if (!text) continue;
        sources.push({
            index: sources.length + 1,
            articleId: article.id,
            title: article.title,
            link: article.link,
            feedTitle: feedTitleById.get(article.feedId),
            publishedAt: article.published,
            text,
        });
    }
    return sources;
}

export function buildAskPrompt(question: string, sources: readonly AskSource[]): string {
    const blocks = sources.map((source) => {
        const byline = source.feedTitle ? ` (${source.feedTitle})` : '';
        return `[${source.index}] ${source.title}${byline}\n${source.text}`;
    });
    return `Question: ${question}\n\nSources:\n${blocks.join('\n\n')}`;
}

const CITATION_RE = /\[(\d+)\]/g;

/** Valid, de-duplicated source numbers cited by the answer, in source order. */
export function parseCitations(answer: string, sourceCount: number): number[] {
    const cited = new Set<number>();
    for (const match of answer.matchAll(CITATION_RE)) {
        const index = Number(match[1]);
        if (index >= 1 && index <= sourceCount) cited.add(index);
    }
    return [...cited].sort((a, b) => a - b);
}

export function citedSources(answer: string, sources: readonly AskSource[]): AskSource[] {
    const byIndex = new Map(sources.map((source) => [source.index, source] as const));
    const cited: AskSource[] = [];
    for (const index of parseCitations(answer, sources.length)) {
        const source = byIndex.get(index);
        if (source) cited.push(source);
    }
    return cited;
}
