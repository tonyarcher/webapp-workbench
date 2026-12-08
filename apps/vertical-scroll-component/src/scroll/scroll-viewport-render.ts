import type { ScrollViewport } from './scroll-viewport';
import type { ScrollItem } from '../types';

const PERCENT = 100;

/** Slides mounted on each side of the active one; keeps DOM and media work bounded. */
export const SLIDE_WINDOW = 2;

const VIEWPORT_PLAY_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M8 5.5v13l11-6.5Z" fill="currentColor"/></svg>`;
const VIEWPORT_PAUSE_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 5h3.5v14H7ZM13.5 5H17v14h-3.5Z" fill="currentColor"/></svg>`;

function host(h: ScrollViewport): any {
    return h as any;
}

export function renderState(h: ScrollViewport): Node | null {
    const hh = host(h);
    if (hh._loading && !hh._items.length) {
        const wrap = document.createElement('div');
        wrap.className = 'scroll-state';
        const skel = document.createElement('div');
        skel.className = 'skeleton-slide';
        wrap.appendChild(skel);
        return wrap;
    }
    if (hh._error) {
        const wrap = document.createElement('div');
        wrap.className = 'scroll-state';
        const t = document.createElement('p');
        t.className = 'state-title';
        t.textContent = 'Could not load the feed';
        const d = document.createElement('p');
        d.className = 'state-detail';
        d.textContent = hh._error;
        const actions = document.createElement('div');
        actions.className = 'state-actions';
        const btn = document.createElement('button');
        btn.className = 'retry-button';
        btn.textContent = 'Retry';
        btn.addEventListener('click', () => hh.onRetry());
        actions.appendChild(btn);
        wrap.append(t, d, actions);
        return wrap;
    }
    if (!hh._loading && hh._items.length === 0) {
        const wrap = document.createElement('div');
        wrap.className = 'scroll-state';
        const t = document.createElement('p');
        t.className = 'state-title';
        t.textContent = 'Nothing here yet';
        wrap.appendChild(t);
        return wrap;
    }
    return null;
}

export function renderSlideItem(
    h: ScrollViewport,
    item: ScrollItem,
    index: number,
    from: number,
    to: number,
    count: number,
): Node {
    const hh = host(h);
    const section = document.createElement('section');
    section.className = 'slide';
    section.style.transform = `translateY(${index * PERCENT}%)`;
    section.style.height = `${PERCENT / count}%`;

    const inner = document.createElement('div');
    inner.className = `slide-inner${index === hh._activeIndex ? ' active' : ''}`;

    const visible = index >= from && index <= to;
    if (visible) {
        const slide = document.createElement('vsc-scroll-slide') as any;
        slide.item = item;
        slide.active = index === hh._activeIndex;
        slide.autoAdvance = hh._autoAdvance;
        inner.appendChild(slide);
    } else {
        const ph = document.createElement('div');
        ph.className = 'slide-placeholder';
        inner.appendChild(ph);
    }
    section.appendChild(inner);
    return section;
}

export function renderChrome(h: ScrollViewport): HTMLElement {
    const hh = host(h);
    const chrome = document.createElement('div');
    chrome.className = 'feed-chrome';

    const prev = document.createElement('button');
    prev.className = 'nav-arrow prev';
    prev.setAttribute('aria-label', 'Previous post');
    prev.textContent = '↑';
    prev.addEventListener('click', () => hh.prevSlide());
    chrome.appendChild(prev);

    if (hh.activeCanPlayPause()) {
        const play = document.createElement('button');
        play.className = 'nav-arrow play';
        play.setAttribute('aria-label', hh._playing ? 'Pause video' : 'Play video');
        play.innerHTML = hh._playing ? VIEWPORT_PAUSE_ICON : VIEWPORT_PLAY_ICON;
        play.addEventListener('click', (e: Event) => hh.toggleActivePlay(e));
        chrome.appendChild(play);
    }

    const next = document.createElement('button');
    next.className = 'nav-arrow next';
    next.setAttribute('aria-label', 'Next post');
    next.textContent = '↓';
    next.addEventListener('click', () => hh.nextSlide());
    chrome.appendChild(next);

    return chrome;
}

export function renderSlides(h: ScrollViewport): Node {
    const hh = host(h);
    const count = hh._items.length;
    const from = Math.max(0, hh._activeIndex - SLIDE_WINDOW);
    const to = Math.min(count - 1, hh._activeIndex + SLIDE_WINDOW);

    const viewport = document.createElement('div');
    viewport.className = `scroll-viewport${hh._dragging ? ' dragging' : ''}`;
    viewport.tabIndex = 0;
    viewport.setAttribute('role', 'group');
    if (hh._label) viewport.setAttribute('aria-label', hh._label);
    viewport.addEventListener('scroll', () => hh.onScroll());
    viewport.addEventListener('pointerdown', (e) => hh.onPointerDown(e as PointerEvent));
    viewport.addEventListener('playback-change', (e) => hh.onPlaybackChange(e as CustomEvent<{ playing: boolean }>));
    viewport.addEventListener('playback-ended', (e) => hh.onPlaybackEnded(e));
    hh.onViewportRef(viewport);

    const slides = document.createElement('div');
    slides.className = 'slides';
    slides.style.height = `${count * PERCENT}%`;
    for (let i = 0; i < count; i++) {
        slides.appendChild(renderSlideItem(h, hh._items[i]!, i, from, to, count));
    }
    viewport.appendChild(slides);

    const chrome = renderChrome(h);
    hh.chromeEl = chrome;
    // A fragment inserts both nodes directly into the shadow root. Wrapping
    // them in a div would make `.scroll-viewport { height: 100% }` resolve
    // against the wrapper's auto height and collapse the scroller.
    const fragment = document.createDocumentFragment();
    fragment.append(viewport, chrome);
    return fragment;
}
