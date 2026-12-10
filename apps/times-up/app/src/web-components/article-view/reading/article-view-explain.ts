import { findDefinitions, type GlossaryHit } from '../../../services/discover/glossary';
import { saveGlossaryEntry } from '../../../services/discover/glossary-store';
import { searchLocalLibrary } from '../../../services/storage/offline-search';
import { getFeeds, getFolders } from '../../../db/db';
import { toastInfo } from '../../../services/platform/toast';
import type { Article } from '../../../packages/core/types';

const MAX_SELECTION_CHARS = 120;
const MAX_SELECTION_WORDS = 12;
const SELECTION_OFFSET_PX = 6;

/** State and handlers the term-explain actions read. The component passes itself. */
export interface TermActionsHost {
    article: Article | null;
    explainedTerm: string | null;
    termHits: GlossaryHit[];
    termLoading: boolean;
    explainBtn: HTMLButtonElement | null;
    shadowRoot: ShadowRoot | null;
    paint(): void;
}

/** Reset term-explain state when the open article changes. */
export function resetTermState(host: TermActionsHost): void {
    host.explainedTerm = null;
    host.termHits = [];
    host.termLoading = false;
    if (host.explainBtn) host.explainBtn.dataset['term'] = '';
    if (host.explainBtn) host.explainBtn.hidden = true;
}

/** Floating Explain button for text selected inside the article panel. */
export function ensureExplainButton(host: TermActionsHost): void {
    if (host.explainBtn || !host.shadowRoot) return;
    const button = document.createElement('button');
    button.className = 'explain-selection-btn';
    button.textContent = 'Explain';
    button.hidden = true;
    button.addEventListener('click', () => {
        button.hidden = true;
        const term = button.dataset['term'] ?? '';
        if (term) void explainTerm(host, term);
    });
    host.explainBtn = button;
    host.shadowRoot.appendChild(button);
}

export function onSelectionChange(host: TermActionsHost): void {
    const button = host.explainBtn;
    if (!button || !host.shadowRoot) return;
    const selection = document.getSelection();
    const text = selection?.toString().trim() ?? '';
    const inside = !!selection?.anchorNode && selection.anchorNode.getRootNode() === host.shadowRoot;
    const words = text ? text.split(/\s+/).length : 0;
    const valid =
        inside &&
        !!selection &&
        !selection.isCollapsed &&
        text.length >= 2 &&
        text.length <= MAX_SELECTION_CHARS &&
        words <= MAX_SELECTION_WORDS;
    if (!valid) {
        button.hidden = true;
        return;
    }
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    button.dataset['term'] = text;
    button.style.left = `${rect.left + rect.width / 2}px`;
    button.style.top = `${rect.bottom + SELECTION_OFFSET_PX}px`;
    button.hidden = false;
}

export async function explainTerm(host: TermActionsHost, term: string): Promise<void> {
    const articleId = host.article?.id ?? null;
    host.explainedTerm = term;
    host.termLoading = true;
    host.termHits = [];
    host.paint();
    host.shadowRoot?.querySelector('.terms-section')?.scrollIntoView({ block: 'nearest' });
    try {
        const library = await searchLocalLibrary(term);
        if (host.article?.id !== articleId || host.explainedTerm !== term) return;
        host.termHits = findDefinitions(term, library, articleId ?? undefined);
    } catch {
        host.termHits = [];
    }
    if (host.article?.id !== articleId || host.explainedTerm !== term) return;
    host.termLoading = false;
    host.paint();
}

export async function saveTermHit(host: TermActionsHost, hit: GlossaryHit): Promise<void> {
    const term = host.explainedTerm;
    if (!term) return;
    const feed = (await getFeeds()).find((f) => f.id === hit.feedId);
    const folderId = feed?.folderIds[0] ?? null;
    const folderTitle = folderId ? ((await getFolders()).find((f) => f.id === folderId)?.title ?? null) : null;
    saveGlossaryEntry({ term, text: hit.text, articleId: hit.articleId, folderId, folderTitle });
    toastInfo('Saved to glossary');
}
