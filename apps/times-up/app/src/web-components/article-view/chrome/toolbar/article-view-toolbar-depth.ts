import { READING_DEPTHS, type ReadingDepth } from '../../../../services/content/reading-depth';
import { el } from '../article-view-dom';
import type { ArticleViewToolbarHost } from './article-view-toolbar-host';

const DEPTH_LABELS: Record<ReadingDepth, string> = { skim: 'Skim', standard: 'Standard', deep: 'Deep' };

export function buildDepthControl(host: ArticleViewToolbarHost): HTMLElement {
    const group = el('div', 'depth-control');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', 'Reading depth');
    for (const depth of READING_DEPTHS) {
        const label = DEPTH_LABELS[depth];
        const button = el('button', host.readingDepth === depth ? 'depth-btn active' : 'depth-btn', label);
        button.type = 'button';
        button.setAttribute('role', 'radio');
        button.setAttribute('aria-checked', String(host.readingDepth === depth));
        button.dataset['depth'] = depth;
        button.tabIndex = host.readingDepth === depth ? 0 : -1;
        button.title = `Reading depth: ${label}`;
        button.addEventListener('click', () => host.onReadingDepthChange(depth));
        group.appendChild(button);
    }
    group.addEventListener('keydown', (event) => {
        const next = nextDepthOnKey(host.readingDepth, (event as KeyboardEvent).key);
        if (!next) return;
        event.preventDefault();
        host.onReadingDepthChange(next);
        const rootNode = group.getRootNode() as ShadowRoot;
        rootNode.querySelector<HTMLElement>(`[data-depth="${next}"]`)?.focus();
    });
    return group;
}

function nextDepthOnKey(current: ReadingDepth, key: string): ReadingDepth | null {
    const index = READING_DEPTHS.indexOf(current);
    if (key === 'ArrowRight' || key === 'ArrowDown') return READING_DEPTHS[(index + 1) % READING_DEPTHS.length] ?? null;
    if (key === 'ArrowLeft' || key === 'ArrowUp')
        return READING_DEPTHS[(index - 1 + READING_DEPTHS.length) % READING_DEPTHS.length] ?? null;
    if (key === 'Home') return READING_DEPTHS[0] ?? null;
    if (key === 'End') return READING_DEPTHS[READING_DEPTHS.length - 1] ?? null;
    return null;
}
