import { extractTerms, type GlossaryHit } from '../../../services/discover/glossary';
import type { Article } from '../../../packages/core/types';
import { stripTags } from '../../../packages/util/text';
import { el } from '../chrome/article-view-dom';

/** State and handlers the terms section reads. The component passes itself. */
export interface TermsHost {
    article: Article | null;
    explainedTerm: string | null;
    termHits: GlossaryHit[];
    termLoading: boolean;
    onExplainTerm(term: string): void;
    onSaveTermHit(hit: GlossaryHit): void;
    onOpenTermSource(articleId: string): void;
}

const MAX_CHIPS = 8;

/** Acronym chips for the open article plus the cited-explanation panel. */
export function buildTermsSection(host: TermsHost): Node[] {
    const article = host.article;
    if (!article) return [];
    const terms = extractTerms(stripTags(article.content ?? article.summary ?? '')).slice(0, MAX_CHIPS);
    if (terms.length === 0 && !host.explainedTerm) return [];
    const section = el('section', 'terms-section');
    section.setAttribute('aria-label', 'Terms in this article');
    const head = el('div', 'terms-head');
    head.appendChild(el('h2', undefined, 'Terms'));
    section.appendChild(head);
    if (terms.length > 0) {
        const chips = el('div', 'term-chips');
        for (const term of terms) chips.appendChild(termChip(host, term));
        section.appendChild(chips);
    }
    if (host.explainedTerm) section.appendChild(explainPanel(host));
    return [section];
}

function termChip(host: TermsHost, term: string): HTMLButtonElement {
    const chip = el('button', 'term-chip', term);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(host.explainedTerm === term));
    chip.addEventListener('click', () => host.onExplainTerm(term));
    return chip;
}

function explainPanel(host: TermsHost): HTMLElement {
    const panel = el('div', 'term-explain');
    panel.appendChild(el('h3', 'term-explain-term', host.explainedTerm ?? ''));
    if (host.termLoading) {
        panel.appendChild(el('p', 'term-explain-empty', 'Looking through your feeds…'));
        return panel;
    }
    if (host.termHits.length === 0) {
        panel.appendChild(el('p', 'term-explain-empty', 'No definitions in your feeds yet.'));
        return panel;
    }
    const list = el('ul', 'term-hits');
    for (const hit of host.termHits) list.appendChild(hitRow(host, hit));
    panel.appendChild(list);
    return panel;
}

function hitRow(host: TermsHost, hit: GlossaryHit): HTMLLIElement {
    const li = el('li', 'term-hit');
    const quote = el('blockquote', 'term-hit-text', hit.text);
    li.appendChild(quote);
    const source = el('button', 'term-hit-source', hit.articleTitle);
    source.type = 'button';
    source.addEventListener('click', () => host.onOpenTermSource(hit.articleId));
    const save = el('button', 'term-hit-save', 'Save to glossary');
    save.type = 'button';
    save.addEventListener('click', () => host.onSaveTermHit(hit));
    li.append(source, save);
    return li;
}
