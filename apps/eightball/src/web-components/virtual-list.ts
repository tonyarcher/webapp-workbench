import { elementScroll, observeElementOffset, observeElementRect, Virtualizer } from '@tanstack/virtual-core';
import type { VirtualItem, VirtualizerOptions } from '@tanstack/virtual-core';
import type { ReactiveController, ReactiveControllerHost } from './controller-types';
const ESTIMATED_ROW_HEIGHT = 120;

// Prefetch runway: start the next page well before the wall so a fast
// wheel/trackpad flick does not sit at the end waiting on the network.
const NEAR_END_THRESHOLD = 1600;

/**
 * Controller adapter over @tanstack/virtual-core for vertical lists inside a
 * component-owned scroll element. Re-syncs count/keys on every host update,
 * auto-fetches via onNearEnd when the viewport approaches the bottom.
 */
/** Stable row identity: numeric id (communities) or canonicalId (posts, S1b). */
function itemKeyOf<TItem extends { id: number } | { canonicalId: string }>(
    item: TItem | undefined,
): string | number | undefined {
    if (!item) return undefined;
    return 'canonicalId' in item ? item.canonicalId : item.id;
}

export class VirtualizerController<TItem extends { id: number } | { canonicalId: string }>
    implements ReactiveController
{
    private virtualizer: Virtualizer<HTMLElement, HTMLElement> | null = null;
    private items: TItem[] = [];
    private readonly host: ReactiveControllerHost & Element;
    private readonly getScrollEl: () => HTMLElement | null;
    private readonly getItems: () => TItem[];
    private readonly onNearEnd: () => void;
    private lastSignature = '';
    private pendingUpdate = false;

    constructor(
        host: ReactiveControllerHost & Element,
        getScrollEl: () => HTMLElement | null,
        getItems: () => TItem[],
        onNearEnd: () => void,
    ) {
        this.host = host;
        this.getScrollEl = getScrollEl;
        this.getItems = getItems;
        this.onNearEnd = onNearEnd;
        host.addController(this);
    }

    private buildOptions(count: number): VirtualizerOptions<HTMLElement, HTMLElement> {
        return {
            count,
            getScrollElement: () => this.getScrollEl(),
            estimateSize: () => ESTIMATED_ROW_HEIGHT,
            overscan: 6,
            indexAttribute: 'data-index',
            getItemKey: (index) => itemKeyOf(this.items[index]) ?? index,
            scrollEndThreshold: NEAR_END_THRESHOLD,
            scrollToFn: elementScroll,
            observeElementRect,
            observeElementOffset,
            onChange: (instance) => {
                const signature = instance
                    .getVirtualItems()
                    .map((item) => `${item.index}:${item.start}`)
                    .join('|');
                if (signature !== this.lastSignature && !this.pendingUpdate) {
                    this.lastSignature = signature;
                    this.pendingUpdate = true;
                    requestAnimationFrame(() => {
                        this.pendingUpdate = false;
                        this.host.requestUpdate();
                    });
                }
                if (instance.getDistanceFromEnd() < NEAR_END_THRESHOLD) this.onNearEnd();
            },
        };
    }

    hostConnected(): void {
        this.sync();
    }

    // Re-syncing before render made virtual-core's ResizeObserver callback
    // schedule another update in a tight loop. hostUpdated already keeps the
    // measure/virtual item state current after each render.
    hostUpdate(): void {}

    hostUpdated(): void {
        this.sync();
        // Content shorter than the runway (first paint, slow instance)
        // would never scroll enough to trip onChange — keep paging until
        // the list actually overflows the viewport by the threshold.
        if (this.virtualizer && this.virtualizer.getDistanceFromEnd() < NEAR_END_THRESHOLD) {
            this.onNearEnd();
        }
    }

    hostDisconnected(): void {
        this.virtualizer = null;
    }

    /**
     * virtual-core only bootstraps its scroll observers inside `_willUpdate()`
     * (that is what the React adapter calls on every render), so it must be
     * invoked after every option change and once on creation.
     */
    private sync(): void {
        this.items = this.getItems();
        if (!this.virtualizer) {
            if (!this.getScrollEl()?.isConnected) return;
            this.virtualizer = new Virtualizer<HTMLElement, HTMLElement>(this.buildOptions(this.items.length));
            // never let measurement reflows move the user's scroll position
            this.virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
        }
        this.virtualizer.setOptions(this.buildOptions(this.items.length));
        this.virtualizer._willUpdate();
    }

    get virtualItems(): VirtualItem[] {
        return this.virtualizer?.getVirtualItems() ?? [];
    }

    get totalSize(): number {
        return this.virtualizer?.getTotalSize() ?? 0;
    }

    measureElement(el: HTMLElement | null): void {
        this.virtualizer?.measureElement(el);
    }
}
