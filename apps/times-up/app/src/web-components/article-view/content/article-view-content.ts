import { navigate } from '../../../packages/core/router';
import type { Article, RowHighlight } from '../../../packages/core/types';
import { noteOriginal } from '../../../packages/data/mutations';
import { formatDate } from '../../../packages/util/dates';
import { readMinutes } from '../../../packages/util/reading-time';
import { bodyLoadStatus } from '../../../services/content/body-load';
import type { ArticleVideo } from '../../../services/content/video';
import type { ArticleKeyword } from '../../../services/discover/keywords';
import { detectLanguage, LANGUAGE_NAMES } from '../../../services/discover/language';
import { domainOf } from '../../../services/url';
import { VideoHeader } from '../../video-header/video-header';
import { appendAll, el } from '../chrome/article-view-dom';
import { renderKeywordPill } from '../../keyword-pill/keyword-pill';
import { whyLineFor, worthMinutesVerdict } from '../signals/article-view-signals';

/**
 * State and handlers the content builders read. The component passes itself
 * (`this as never`, matching the article-list render modules).
 */
export interface ArticleViewContentHost {
    article: Article | null;
    keywords: ArticleKeyword[];
    highlightsOn: boolean;
    keyLines: RowHighlight | null;
    keyLinesLoading: boolean;
    onToggleKeyLines(): void;
}

export function buildTitle(a: Article, link: string | undefined): Node[] {
    const h1 = el('h1');
    if (link) {
        const anchor = el('a', undefined, a.title);
        anchor.href = link;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.addEventListener('click', () => noteOriginal(a.id, a.title));
        h1.appendChild(anchor);
    } else {
        h1.textContent = a.title;
    }
    return [h1];
}

export function buildMeta(host: ArticleViewContentHost, a: Article): Node[] {
    const meta = el('div', 'meta');
    meta.appendChild(el('span', undefined, domainOf(a.link) || 'unknown source'));
    meta.appendChild(el('span', undefined, formatDate(a.published)));
    if (a.author) {
        const authorButton = el('button', 'meta-author-link', `by ${a.author}`);
        authorButton.type = 'button';
        authorButton.title = `Open dossier for ${a.author}`;
        authorButton.addEventListener('click', () => navigate({ kind: 'dossier', key: `author:${a.author}` }));
        meta.appendChild(authorButton);
    }
    const minutes = readMinutes(a.content, a.summary, a.bodyWords);
    if (minutes > 0) meta.appendChild(el('span', undefined, `${minutes} min read`));
    const { verdict, why } = worthMinutesVerdict(a);
    const worth = el('span', 'worth-badge', verdict);
    worth.title = why;
    meta.appendChild(worth);
    const lang = detectLanguage(a.content ?? a.summary ?? '');
    if (lang !== 'en') {
        const badge = el('span', 'lang-badge', LANGUAGE_NAMES[lang] ?? lang);
        badge.title = 'Original language';
        meta.appendChild(badge);
    }
    appendAll(meta, buildHighlightsToggle(host));
    return [meta, ...buildKeywords(host)];
}

export function buildKeywords(host: ArticleViewContentHost): Node[] {
    if (!host.keywords.length) return [];
    const box = el('div', 'keywords');
    box.setAttribute('aria-label', 'Article keywords');
    box.appendChild(el('span', 'keywords-label', 'Keywords'));
    for (const k of host.keywords) box.appendChild(renderKeywordPill(k.word));
    return [box];
}

export function buildKeyLines(host: ArticleViewContentHost): Node[] {
    if (!host.highlightsOn) return [];
    const result = host.keyLines;
    const has = !!result && result.available && result.excerpts.length > 0;
    const settledEmpty = !host.keyLinesLoading && !has;
    const section = el('section', 'key-lines');
    section.setAttribute('aria-label', 'Key lines');

    const head = el('div', 'key-lines-head');
    head.appendChild(el('h2', undefined, 'Key lines'));
    const hide = el('button', 'key-lines-toggle', 'Hide');
    hide.setAttribute('aria-pressed', String(host.highlightsOn));
    hide.addEventListener('click', () => host.onToggleKeyLines());
    head.appendChild(hide);
    section.appendChild(head);

    if (host.keyLinesLoading && !has) {
        section.appendChild(el('div', 'skl'));
        section.appendChild(el('div', 'skl skl-short'));
    }
    if (settledEmpty) section.appendChild(el('p', 'key-why', 'No key lines found for this article.'));
    if (has && result) {
        const list = el('ul');
        for (const e of result.excerpts) {
            const li = el('li');
            li.appendChild(el('blockquote', undefined, e.text));
            list.appendChild(li);
        }
        section.appendChild(list);
        section.appendChild(
            el('p', 'key-why', `From this article · ${whyLineFor(result, host.keywords, host.article)}`),
        );
    }
    return [section];
}

export function buildHighlightsToggle(host: ArticleViewContentHost): Node[] {
    if (host.highlightsOn) return [];
    const toggle = el('button', 'key-lines-toggle', 'Key lines');
    toggle.setAttribute('aria-pressed', 'false');
    toggle.addEventListener('click', () => host.onToggleKeyLines());
    return [toggle];
}

/** Load-status line, optional embedded video, and sanitized article body. */
export function buildContentNodes(
    a: Article,
    body: string,
    video: ArticleVideo | undefined,
    bodyLoading: boolean,
): Node[] {
    const nodes: Node[] = [];
    const loadStatus = bodyLoadStatus(a, bodyLoading);
    if (loadStatus.text) {
        const status = el('p', 'body-status', loadStatus.text);
        status.setAttribute('role', 'status');
        if (loadStatus.busy) status.setAttribute('aria-busy', 'true');
        nodes.push(status);
    }
    if (video) {
        const header = document.createElement('video-header') as VideoHeader;
        header.className = 'expanded-video';
        header.mode = 'embed';
        header.video = video;
        header.videoTitle = a.title;
        nodes.push(header);
    }
    if (body) {
        const content = el('div', 'content');
        // sanitized: body is sanitizeHtml(a.content), computed by the caller.
        content.innerHTML = body;
        nodes.push(content);
    } else if (a.summary) {
        nodes.push(el('div', 'content', a.summary));
    } else {
        nodes.push(el('p', 'content', 'No content available for this article.'));
    }
    return nodes;
}
