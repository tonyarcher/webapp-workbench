import { detectCorrection } from '../../../services/filters/corrections';
import type { AskResult } from '../../../packages/core/types';
import { el } from '../chrome/article-view-dom';

const COMPANION_SEED_WORDS = 3;
const PERCENT = 100;

/** Seed query for related coverage: top article keywords beat the full title, whose rare words rarely all co-occur in another row. */
export function companionSeedQuestion(title: string | undefined, keywordWords: readonly string[]): string {
    const seeded = keywordWords
        .map((w) => w.trim())
        .filter(Boolean)
        .slice(0, COMPANION_SEED_WORDS)
        .join(' ');
    return seeded || (title ?? '').trim();
}

export interface CompanionHost {
    companionOpen: boolean;
    companionLoading: boolean;
    companionResults: AskResult[] | null;
    companionError: string | null;
    onToggleCompanion(): void;
    onOpenCompanionResult(result: AskResult): void;
}

/**
 * Reading companion section: related rows from the reader's own library via
 * the ask pipeline. Every item cites its source row; opening one loads that
 * exact article. Correction badges reuse the conservative L5 detector.
 */
export function buildCompanion(host: CompanionHost): Node[] {
    const section = el('section', 'companion');
    section.setAttribute('aria-label', 'Reading companion');
    const head = el('div', 'companion-head');
    head.appendChild(el('h2', undefined, 'Reading companion'));
    const toggle = el(
        'button',
        'companion-toggle',
        host.companionOpen ? 'Hide related coverage' : 'What my other feeds say',
    );
    toggle.setAttribute('aria-expanded', String(host.companionOpen));
    toggle.addEventListener('click', () => host.onToggleCompanion());
    head.appendChild(toggle);
    section.appendChild(head);
    if (!host.companionOpen) return [section];
    if (host.companionLoading) {
        section.appendChild(el('div', 'skl skl-short'));
        return [section];
    }
    if (host.companionError) {
        section.appendChild(el('p', 'companion-error', host.companionError));
    } else if (!host.companionResults || host.companionResults.length === 0) {
        section.appendChild(el('p', 'companion-empty', 'No related coverage in your feeds yet.'));
    } else {
        const list = el('ul', 'companion-list');
        for (const result of host.companionResults) list.appendChild(buildItem(host, result));
        section.appendChild(list);
    }
    return [section];
}

function buildItem(host: CompanionHost, result: AskResult): HTMLLIElement {
    const item = el('li', 'companion-item');
    const open = el('button', 'companion-open', result.title);
    open.type = 'button';
    open.setAttribute('aria-label', `Open: ${result.title}`);
    open.addEventListener('click', () => host.onOpenCompanionResult(result));
    item.appendChild(open);
    const signal = detectCorrection({ title: result.title, summary: result.text });
    if (signal) item.appendChild(el('span', `companion-badge companion-${signal.kind}`, signal.label));
    const metaParts: string[] = [];
    if (result.feedTitle) metaParts.push(result.feedTitle);
    if (result.publishedAt) metaParts.push(new Date(result.publishedAt).toLocaleDateString());
    metaParts.push(`${Math.round(result.score * PERCENT)}% match`);
    item.appendChild(el('p', 'companion-meta', metaParts.join(' · ')));
    item.appendChild(el('blockquote', undefined, result.text));
    return item;
}
