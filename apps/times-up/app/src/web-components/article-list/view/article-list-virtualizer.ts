import { elementScroll, observeElementOffset, observeElementRect, type Virtualizer } from '@tanstack/virtual-core';
import type { ListViewType } from '../../../packages/core/types';

const HEADLINE_ROW_HEIGHT = 46;
const STANDARD_ROW_HEIGHT = 82;

export const CARD_MIN_WIDTH = 240;
export const CARD_HEIGHT = 470;
export const CARD_ROW_GAP = 32;
export const CARD_ROW_HEIGHT = CARD_HEIGHT + CARD_ROW_GAP;
export const DEFAULT_CARD_COLS = 3;

export function virtualizerOptionsFor(host: {
    items: { id: string }[];
    listView: ListViewType;
    cols: number;
    scrollElRef: { value: HTMLDivElement | null };
    requestUpdate(): void;
}) {
    const cards = host.listView === 'cards';
    return {
        count: cards ? Math.max(1, Math.ceil(host.items.length / Math.max(1, host.cols))) : host.items.length,
        getScrollElement: () => host.scrollElRef.value ?? null,
        estimateSize: () =>
            cards ? CARD_ROW_HEIGHT : host.listView === 'headline' ? HEADLINE_ROW_HEIGHT : STANDARD_ROW_HEIGHT,
        getItemKey: (index: number) => (cards ? `row:${index}` : (host.items[index]?.id ?? index)),
        overscan: 8,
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
