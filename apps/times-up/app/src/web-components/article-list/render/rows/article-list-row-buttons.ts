import { anchorFromEvent } from '../../../menu-popover';
import { isDeranked } from '../../../../services/interests/interesting-settings';
import type { Article } from '../../../../packages/core/types';
import { el, svgIcon } from '../../interaction/article-list-dom';
import { groupIsStarred } from '../../../../services/feeds/article-dedup';

export const POPULARITY_THRESHOLD = 4;

const DERANK_ACTIVE = 'M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z';
const DERANK_SLASH = 'M4 4l16 16';
const BOOKMARK = 'M6 4h12v17l-6-4-6 4z';

export function derankButton(article: Article): HTMLButtonElement {
    const active = isDeranked(article.id);
    const button = el('button', 'derank');
    button.setAttribute('aria-label', active ? 'Marked not interesting' : 'Not interesting');
    button.setAttribute('aria-pressed', String(active));
    button.title = active ? 'Marked not interesting' : 'Not interesting';
    if (active) {
        button.appendChild(
            svgIcon({ viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, [
                ['path', { fill: 'currentColor', d: DERANK_ACTIVE }],
                [
                    'path',
                    {
                        d: DERANK_SLASH,
                        fill: 'none',
                        stroke: 'currentColor',
                        'stroke-width': '2.2',
                        'stroke-linecap': 'round',
                    },
                ],
            ]),
        );
    } else {
        button.appendChild(
            svgIcon(
                {
                    viewBox: '0 0 24 24',
                    'aria-hidden': 'true',
                    focusable: 'false',
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': '1.8',
                    'stroke-linecap': 'round',
                    'stroke-linejoin': 'round',
                },
                [
                    ['path', { d: DERANK_ACTIVE }],
                    ['path', { d: DERANK_SLASH }],
                ],
            ),
        );
    }
    button.addEventListener('click', (e) => {
        e.stopPropagation();
        button.dispatchEvent(
            new CustomEvent('toggle-derank', {
                bubbles: true,
                composed: true,
                detail: { id: article.id, title: article.title },
            }),
        );
    });
    return button;
}

export function saveButton(
    article: Article,
    saved: boolean,
    onSave: (e: Event, article: Article) => void,
): HTMLButtonElement {
    const button = el('button', 'card-action');
    button.type = 'button';
    button.setAttribute('aria-label', 'Save for later');
    button.setAttribute('aria-pressed', String(saved));
    button.title = saved ? 'Saved for later' : 'Save for later';
    button.appendChild(
        svgIcon({ viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, [
            [
                'path',
                {
                    fill: saved ? 'currentColor' : 'none',
                    stroke: 'currentColor',
                    'stroke-width': '1.8',
                    'stroke-linejoin': 'round',
                    d: BOOKMARK,
                },
            ],
        ]),
    );
    button.addEventListener('click', (e) => {
        e.stopPropagation();
        onSave(e, article);
    });
    return button;
}

/** White overlay controls that appear over the cover on hover or focus. */
export function cardActions(
    article: Article,
    saved: boolean,
    onStar: (e: Event, article: Article) => void,
    onSave?: (e: Event, article: Article) => void,
): HTMLElement {
    const layer = el('div', 'grid-card-actions');
    const star = starButton(article, onStar);
    star.className = 'card-action star';
    const derank = derankButton(article);
    derank.className = 'card-action';
    const more = el('button', 'card-action', '⋯');
    let cancelTimer: ReturnType<typeof setTimeout> | null = null;
    const cancelPress = () => {
        if (cancelTimer !== null) clearTimeout(cancelTimer);
        cancelTimer = null;
        more.dispatchEvent(
            new CustomEvent('card-menu-pointercancel', {
                detail: { articleId: article.id },
                bubbles: true,
                composed: true,
            }),
        );
    };
    more.addEventListener('pointerdown', () => {
        if (cancelTimer !== null) clearTimeout(cancelTimer);
        cancelTimer = null;
        more.dispatchEvent(
            new CustomEvent('card-menu-pointerdown', {
                detail: { articleId: article.id },
                bubbles: true,
                composed: true,
            }),
        );
    });
    more.addEventListener('pointercancel', cancelPress);
    more.addEventListener('contextmenu', cancelPress);
    more.addEventListener('pointerleave', (e) => {
        if (e.buttons !== 0) cancelPress();
    });
    more.addEventListener('pointerup', () => {
        cancelTimer = setTimeout(cancelPress, 0);
    });
    more.setAttribute('aria-label', 'Manage feed folders');
    more.title = 'Manage feed folders';
    more.addEventListener('click', (e) => {
        if (cancelTimer !== null) clearTimeout(cancelTimer);
        cancelTimer = null;
        e.stopPropagation();
        more.dispatchEvent(
            new CustomEvent('open-feed-folders', {
                bubbles: true,
                composed: true,
                detail: { feedId: article.feedId, anchor: anchorFromEvent(e), articleId: article.id },
            }),
        );
    });
    layer.appendChild(derank);
    layer.appendChild(star);
    if (onSave) layer.appendChild(saveButton(article, saved, onSave));
    layer.appendChild(more);
    return layer;
}

/** Star toggle with its glyph hidden from the name computation. */
export function starButton(article: Article, onStar: (e: Event, article: Article) => void): HTMLButtonElement {
    const button = el('button', 'star');
    const starred = groupIsStarred(article);
    button.setAttribute('aria-label', starred ? 'Unstar' : 'Star');
    button.setAttribute('aria-pressed', String(starred));
    const glyph = el('span', undefined, starred ? '★' : '☆');
    glyph.setAttribute('aria-hidden', 'true');
    button.appendChild(glyph);
    button.addEventListener('click', (e) => onStar(e, article));
    return button;
}

export function externalIcon(): SVGElement {
    return svgIcon({ viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, [
        [
            'path',
            {
                d: 'M14 4h6v6M20 4l-9 9M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
                fill: 'none',
                stroke: 'currentColor',
                'stroke-width': '2',
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round',
            },
        ],
    ]);
}

export function origLink(link: string): HTMLAnchorElement {
    const anchor = document.createElement('a');
    anchor.className = 'orig-link';
    anchor.href = link;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.title = 'Open original';
    anchor.setAttribute('aria-label', 'Open original');
    anchor.appendChild(externalIcon());
    return anchor;
}
