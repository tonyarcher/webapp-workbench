const SCROLL_STEP_PX = 160;
const EDGE_PX = 4;
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export interface ScrollArrows {
    left: HTMLButtonElement;
    right: HTMLButtonElement;
    /** Re-read the scroller's overflow after its content or size changes. */
    sync: () => void;
    /** Remove the scroll listener and the arrow buttons. */
    disconnect: () => void;
}

function arrowButton(label: string, glyph: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'scroll-arrow';
    button.textContent = glyph;
    button.setAttribute('aria-label', label);
    button.hidden = true;
    return button;
}

function scrollByStep(scroller: HTMLElement, direction: number): void {
    const behavior: ScrollBehavior = window.matchMedia(REDUCED_MOTION_QUERY).matches ? 'auto' : 'smooth';
    scroller.scrollBy({ left: direction * SCROLL_STEP_PX, behavior });
}

/**
 * Twitter-style edge arrows for a horizontally scrolling row.
 *
 * The caller owns re-syncing when content changes: call `sync` after a render,
 * or observe the row's size and call it from the observer. Keeping observers
 * out of here lets short-lived rows (a re-rendered toolbar) be collected
 * without leaking a subscription.
 */
export function attachScrollArrows(scroller: HTMLElement): ScrollArrows {
    const left = arrowButton('Scroll left', '‹');
    const right = arrowButton('Scroll right', '›');
    const sync = (): void => {
        const max = scroller.scrollWidth - scroller.clientWidth;
        left.hidden = scroller.scrollLeft <= EDGE_PX;
        right.hidden = scroller.scrollLeft >= max - EDGE_PX;
    };
    const onScroll = (): void => sync();
    left.addEventListener('click', () => scrollByStep(scroller, -1));
    right.addEventListener('click', () => scrollByStep(scroller, 1));
    scroller.addEventListener('scroll', onScroll, { passive: true });
    // A row can be measured before its final layout (detached render, late
    // fonts). Re-sync when the user reaches for it, so the arrows are never
    // stale at the moment they matter.
    scroller.addEventListener('pointerenter', onScroll, { passive: true });
    scroller.addEventListener('focusin', onScroll);
    scroller.addEventListener('touchstart', onScroll, { passive: true });
    sync();
    // Callers attach before the row is mounted, when layout reads as zero.
    // One deferred resync catches the first real layout without keeping an
    // observer (and the row) alive.
    const layoutFrame = requestAnimationFrame(() => sync());
    const disconnect = (): void => {
        cancelAnimationFrame(layoutFrame);
        scroller.removeEventListener('scroll', onScroll);
        scroller.removeEventListener('pointerenter', onScroll);
        scroller.removeEventListener('focusin', onScroll);
        scroller.removeEventListener('touchstart', onScroll);
        left.remove();
        right.remove();
    };
    return { left, right, sync, disconnect };
}
