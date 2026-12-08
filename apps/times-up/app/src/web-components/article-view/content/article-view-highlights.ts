import { anchorFromRange, locateAnchor, type HighlightAnchor } from '../../../services/highlights/highlight-anchor';
import { highlightsApi } from '../../../services/api';
import type { Article, ArticleHighlight, HighlightColor } from '../../../packages/core/types';
import { el } from '../chrome/article-view-dom';

/**
 * C5 user highlights in the article view: persisted passages re-anchored
 * into the rendered body as colored marks, with a small bar for creating a
 * highlight from the current selection and editing margin notes on marks.
 */
export interface ArticleHighlightHost {
    article: Article | null;
    articleHighlights: ArticleHighlight[];
    activeHighlightId: string | null;
    pendingAnchor: HighlightAnchor | null;
    highlightDraft: string;
    highlightBarOpen: boolean;
    root: ShadowRoot | null;
    paint(): void;
}

const HIGHLIGHT_COLORS: HighlightColor[] = ['yellow', 'green', 'blue', 'pink'];

export async function loadArticleHighlights(host: ArticleHighlightHost): Promise<void> {
    const article = host.article;
    if (!article) {
        host.articleHighlights = [];
        return;
    }
    try {
        const list = await highlightsApi.list(article.id);
        if (host.article?.id !== article.id) return;
        host.articleHighlights = list;
        host.paint();
    } catch {
        if (host.article?.id === article.id) host.articleHighlights = [];
    }
}

function collectTextNodes(container: Node, includeMarks = false): Text[] {
    const nodes: Text[] = [];
    const walk = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) {
            nodes.push(node as Text);
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const element = node as HTMLElement;
        if (element.tagName === 'SCRIPT' || element.tagName === 'STYLE') return;
        if (element.tagName === 'MARK' && !includeMarks) return;
        for (const child of node.childNodes) walk(child);
    };
    walk(container);
    return nodes;
}

/** Wrap every re-locatable highlight in the container in a colored mark. */
export function wrapArticleHighlights(container: HTMLElement, highlights: ArticleHighlight[]): void {
    const initialNodes = collectTextNodes(container, true);
    const initialFull = initialNodes.map((node) => node.data).join('');
    const located: Array<{ highlight: ArticleHighlight; start: number; end: number }> = [];
    for (const highlight of highlights) {
        const range = locateAnchor(fullText(initialFull), anchorOf(highlight));
        if (range) located.push({ highlight, start: range.start, end: range.end });
    }
    // Outer ranges wrap first so contained highlights nest inside them and stay clickable innermost.
    located.sort((a, b) => a.start - b.start || b.end - a.end);
    for (const entry of located) wrapLocated(container, entry.highlight);
}

function fullText(text: string): string {
    return text;
}

function anchorOf(highlight: ArticleHighlight): HighlightAnchor {
    return { quote: highlight.quote, prefix: highlight.prefix ?? '', suffix: highlight.suffix ?? '' };
}

/**
 * Wrap one highlight against the current DOM. Re-collecting and
 * re-locating per highlight keeps offsets honest after earlier wraps
 * split text nodes; segments already inside another mark nest instead
 * of truncating, so overlapping highlights each keep full coverage.
 */
function wrapLocated(container: HTMLElement, highlight: ArticleHighlight): void {
    const textNodes = collectTextNodes(container, true);
    const full = textNodes.map((node) => node.data).join('');
    const range = locateAnchor(full, anchorOf(highlight));
    if (!range) return;
    const segments: Array<{ node: Text; offset: number; length: number }> = [];
    let offset = 0;
    for (const node of textNodes) {
        const nodeStart = offset;
        const nodeEnd = offset + node.data.length;
        offset = nodeEnd;
        const segStart = Math.max(range.start, nodeStart);
        const segEnd = Math.min(range.end, nodeEnd);
        if (segEnd > segStart) segments.push({ node, offset: segStart - nodeStart, length: segEnd - segStart });
    }
    for (const segment of segments.reverse()) {
        const middle = segment.node.splitText(segment.offset);
        middle.splitText(segment.length);
        const mark = document.createElement('mark');
        mark.className = `hl hl-${highlight.color}`;
        mark.dataset['hlId'] = highlight.id;
        middle.parentNode?.insertBefore(mark, middle);
        mark.appendChild(middle);
    }
}

function offsetOf(textNodes: Text[], target: Node, targetOffset: number): number | null {
    let offset = 0;
    for (const node of textNodes) {
        if (node === target) return offset + targetOffset;
        offset += node.data.length;
    }
    return null;
}

/** Selection ended inside the article body: arm the create bar for its anchor. */
export function handleHighlightSelection(host: ArticleHighlightHost): void {
    if (!host.article || !host.root) return;
    const container = host.root.querySelector('.content');
    const selection = document.getSelection();
    if (!container || !selection || selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) return;
    const textNodes = collectTextNodes(container, true);
    const full = textNodes.map((node) => node.data).join('');
    const start = offsetOf(textNodes, range.startContainer, range.startOffset);
    const end = offsetOf(textNodes, range.endContainer, range.endOffset);
    if (start === null || end === null || end <= start) return;
    host.pendingAnchor = anchorFromRange(full, start, end);
    host.activeHighlightId = null;
    host.highlightDraft = '';
    host.highlightBarOpen = true;
    syncHighlightBar(host);
}

/**
 * Show or refresh the highlight bar in place. Selection arming calls this
 * instead of repainting: a repaint rebuilds the article DOM and collapses
 * the reader's selection (and with it the Explain flow).
 */
export function syncHighlightBar(host: ArticleHighlightHost): void {
    if (!host.root) return;
    host.root.querySelector('.hl-bar')?.remove();
    if (!host.highlightBarOpen) return;
    const bar = buildHighlightBar(host)[0];
    if (!bar) return;
    const body = host.root.querySelector('.body');
    (body ?? host.root).appendChild(bar);
}

/** Clicking a mark opens its note editor. */
export function handleHighlightClick(host: ArticleHighlightHost, event: Event): void {
    for (const node of event.composedPath()) {
        if (node instanceof HTMLElement && node.classList.contains('hl') && node.dataset['hlId']) {
            openHighlightEditor(host, node.dataset['hlId']);
            return;
        }
    }
}

function openHighlightEditor(host: ArticleHighlightHost, highlightId: string): void {
    const highlight = host.articleHighlights.find((entry) => entry.id === highlightId);
    if (!highlight) return;
    host.activeHighlightId = highlightId;
    host.pendingAnchor = null;
    host.highlightDraft = highlight.note ?? '';
    host.highlightBarOpen = true;
    host.paint();
}

function closeBar(host: ArticleHighlightHost): void {
    host.highlightBarOpen = false;
    host.pendingAnchor = null;
    host.activeHighlightId = null;
    host.paint();
}

async function createPending(host: ArticleHighlightHost, color: HighlightColor): Promise<void> {
    const article = host.article;
    const anchor = host.pendingAnchor;
    if (!article || !anchor) return;
    const articleId = article.id;
    try {
        const created = await highlightsApi.create(articleId, { ...anchor, color });
        if (host.article?.id !== articleId) return;
        host.articleHighlights = [...host.articleHighlights, created];
    } catch {
        if (host.article?.id !== articleId) return;
        // The bar closes either way; a failed save must not wedge the article.
    }
    document.getSelection()?.removeAllRanges();
    closeBar(host);
}

function activeHighlight(host: ArticleHighlightHost): ArticleHighlight | undefined {
    return host.articleHighlights.find((entry) => entry.id === host.activeHighlightId);
}

async function saveActiveNote(host: ArticleHighlightHost): Promise<void> {
    const article = host.article;
    const highlight = activeHighlight(host);
    if (!article || !highlight) return;
    const articleId = article.id;
    const highlightId = highlight.id;
    try {
        const updated = await highlightsApi.update(articleId, highlightId, { note: host.highlightDraft });
        if (host.article?.id !== articleId) return;
        host.articleHighlights = host.articleHighlights.map((entry) => (entry.id === updated.id ? updated : entry));
    } catch {
        if (host.article?.id !== articleId) return;
        // Keep the editor open on failure would trap the reader; close anyway.
    }
    if (host.activeHighlightId === highlightId) closeBar(host);
    else host.paint();
}

async function applyActiveColor(host: ArticleHighlightHost, color: HighlightColor): Promise<void> {
    const article = host.article;
    const highlight = activeHighlight(host);
    if (!article || !highlight) return;
    const articleId = article.id;
    try {
        const updated = await highlightsApi.update(articleId, highlight.id, { color });
        if (host.article?.id !== articleId) return;
        host.articleHighlights = host.articleHighlights.map((entry) => (entry.id === updated.id ? updated : entry));
        host.paint();
    } catch {
        // Leave the mark color unchanged when the save fails.
    }
}

async function deleteActive(host: ArticleHighlightHost): Promise<void> {
    const article = host.article;
    const highlight = activeHighlight(host);
    if (!article || !highlight) return;
    const articleId = article.id;
    const highlightId = highlight.id;
    try {
        await highlightsApi.remove(articleId, highlightId);
        if (host.article?.id !== articleId) return;
        host.articleHighlights = host.articleHighlights.filter((entry) => entry.id !== highlightId);
    } catch {
        if (host.article?.id !== articleId) return;
        // Keep the highlight when the delete fails.
    }
    if (host.activeHighlightId === highlightId) closeBar(host);
    else host.paint();
}

function colorButton(host: ArticleHighlightHost, color: HighlightColor, onPick: () => void): HTMLButtonElement {
    const button = el('button', `hl-swatch hl-${color}`);
    button.type = 'button';
    button.setAttribute('aria-label', `Highlight ${color}`);
    button.title = `Highlight ${color}`;
    button.addEventListener('click', () => onPick());
    void host;
    return button;
}

/** The create/edit bar shown while a selection or an existing mark is active. */
export function buildHighlightBar(host: ArticleHighlightHost): Node[] {
    if (!host.highlightBarOpen) return [];
    const bar = el('div', 'hl-bar');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Highlight actions');
    if (host.pendingAnchor) {
        const label = el('span', 'hl-bar-label', 'Highlight:');
        bar.appendChild(label);
        for (const color of HIGHLIGHT_COLORS) {
            bar.appendChild(colorButton(host, color, () => void createPending(host, color)));
        }
    } else if (activeHighlight(host)) {
        const area = document.createElement('textarea');
        area.className = 'hl-note-input';
        area.setAttribute('aria-label', 'Margin note');
        area.value = host.highlightDraft;
        area.rows = 2;
        area.addEventListener('input', () => {
            host.highlightDraft = area.value;
        });
        bar.appendChild(area);
        for (const color of HIGHLIGHT_COLORS) {
            bar.appendChild(colorButton(host, color, () => void applyActiveColor(host, color)));
        }
        const save = el('button', 'btn hl-bar-btn', 'Save note');
        save.type = 'button';
        save.addEventListener('click', () => void saveActiveNote(host));
        const remove = el('button', 'btn hl-bar-btn', 'Delete');
        remove.type = 'button';
        remove.addEventListener('click', () => void deleteActive(host));
        bar.append(save, remove);
    } else {
        return [];
    }
    const close = el('button', 'btn hl-bar-btn', 'Close');
    close.type = 'button';
    close.addEventListener('click', () => closeBar(host));
    bar.appendChild(close);
    return [bar];
}
