import { elementScroll, observeElementOffset, observeElementRect, type Virtualizer } from '@tanstack/virtual-core';
import type { ListDensity, ListViewType } from '../../../packages/core/types';

const COMPACT_HEADLINE_ROW_HEIGHT = 46;
const COMFORTABLE_HEADLINE_ROW_HEIGHT = 54;
const COMPACT_STANDARD_ROW_HEIGHT = 82;
// Comfortable adds vertical padding and row/text gaps; estimate high so freshly
// mounted rows do not overlap before the ResizeObserver measures them.
const COMFORTABLE_STANDARD_ROW_HEIGHT = 100;

export const CARD_MIN_WIDTH = 240;
export const CARD_HEIGHT = 470;
// The measured card row is the fixed-height card plus .row.cards' bottom
// padding. The 32px CSS row-gap only separates grid rows inside one virtual
// row, and a virtual row holds exactly one. Estimating 32px high made every
// freshly mounted row jump up when the virtualizer measured it.
const CARD_ROW_BOTTOM_PADDING = 16;
export const CARD_ROW_HEIGHT = CARD_HEIGHT + CARD_ROW_BOTTOM_PADDING;
export const DEFAULT_CARD_COLS = 3;
// Newspaper model: mount every row of the loaded list instead of windowing,
// so scrolling never mounts (or flashes) fresh content. The cap keeps a
// huge accumulated list from mounting thousands of rows; past it the
// virtualizer windows with a small overscan as before.
const MOUNT_ALL_MAX_ROWS = 60;
const WINDOWED_OVERSCAN = 8;

export function virtualizerOptionsFor(host: {
    items: { id: string }[];
    listView: ListViewType;
    density: ListDensity;
    cols: number;
    scrollElRef: { value: HTMLDivElement | null };
    requestUpdate(): void;
}) {
    const cards = host.listView === 'cards';
    const compact = host.density === 'compact';
    const headlineHeight = compact ? COMPACT_HEADLINE_ROW_HEIGHT : COMFORTABLE_HEADLINE_ROW_HEIGHT;
    const standardHeight = compact ? COMPACT_STANDARD_ROW_HEIGHT : COMFORTABLE_STANDARD_ROW_HEIGHT;
    const count = cards ? Math.max(1, Math.ceil(host.items.length / Math.max(1, host.cols))) : host.items.length;
    return {
        count,
        getScrollElement: () => host.scrollElRef.value ?? null,
        estimateSize: () => (cards ? CARD_ROW_HEIGHT : host.listView === 'headline' ? headlineHeight : standardHeight),
        getItemKey: (index: number) => (cards ? `row:${index}` : (host.items[index]?.id ?? index)),
        overscan: count <= MOUNT_ALL_MAX_ROWS ? count : WINDOWED_OVERSCAN,
        scrollEndThreshold: 300,
        scrollToFn: elementScroll,
        observeElementRect,
        observeElementOffset,
        measureElement: measureRow,
        onChange: () => host.requestUpdate(),
    };
}

function measureRow(
    element: HTMLDivElement,
    entry: ResizeObserverEntry | undefined,
    instance: Virtualizer<HTMLDivElement, HTMLDivElement>,
): number {
    const box = entry?.borderBoxSize?.[0];
    if (box && box.blockSize > 0) return Math.round(box.blockSize);
    const height = element.offsetHeight;
    if (height > 0) return height;
    return instance.options.estimateSize(instance.indexFromElement(element));
}
