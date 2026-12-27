export interface ReactiveController {
    hostConnected?(): void;
    hostDisconnected?(): void;
    hostUpdate?(): void;
    hostUpdated?(): void;
}
export interface ReactiveControllerHost {
    addController(c: ReactiveController): void;
    requestUpdate(): void;
}
const ESTIMATED_ROW_HEIGHT = 120;
const OVERSCAN = 6;
const NEAR_END_THRESHOLD = 1600;
const DEFAULT_CONTAINER_HEIGHT = 600;

export interface VirtualItem {
    index: number;
    start: number;
    size: number;
}

export class VirtualizerController<TItem> implements ReactiveController {
    private items: TItem[] = [];
    private readonly host: ReactiveControllerHost & Element;
    private readonly getScrollEl: () => HTMLElement | null;
    private readonly getItems: () => TItem[];
    private readonly onNearEnd: () => void;
    private scrollTop = 0;
    private containerHeight = 0;
    private heights: number[] = [];
    private unlisten: (() => void) | null = null;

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

    hostConnected(): void {
        this.sync();
        this.attach();
    }
    hostUpdate(): void {}
    hostUpdated(): void {
        this.sync();
        this.checkNearEnd();
    }
    hostDisconnected(): void {
        if (this.unlisten) this.unlisten();
        this.unlisten = null;
    }

    private sync(): void {
        this.items = this.getItems();
        if (this.heights.length !== this.items.length) this.heights = this.items.map(() => ESTIMATED_ROW_HEIGHT);
    }

    private attach(): void {
        const el = this.getScrollEl();
        if (!el || this.unlisten) return;
        const onScroll = () => {
            this.scrollTop = el.scrollTop;
            this.containerHeight = el.clientHeight;
            this.host.requestUpdate();
            this.checkNearEnd();
        };
        el.addEventListener('scroll', onScroll, { passive: true });
        this.unlisten = () => el.removeEventListener('scroll', onScroll);
        this.containerHeight = el.clientHeight;
    }

    private offsets(): number[] {
        const acc = [0];
        for (let i = 0; i < this.items.length; i++) acc.push((acc[i] ?? 0) + (this.heights[i] || ESTIMATED_ROW_HEIGHT));
        return acc;
    }

    get virtualItems(): VirtualItem[] {
        const offs = this.offsets();
        const total = offs[offs.length - 1] ?? 0;
        if (total === 0) return [];
        const startIdx = this.binarySearch(offs, this.scrollTop);
        const endScroll = this.scrollTop + (this.containerHeight || DEFAULT_CONTAINER_HEIGHT);
        let endIdx = startIdx;
        while (endIdx < this.items.length && (offs[endIdx] ?? 0) < endScroll) endIdx++;
        const from = Math.max(0, startIdx - OVERSCAN);
        const to = Math.min(this.items.length, endIdx + OVERSCAN);
        const out: VirtualItem[] = [];
        for (let i = from; i < to; i++)
            out.push({ index: i, start: offs[i] ?? 0, size: this.heights[i] || ESTIMATED_ROW_HEIGHT });
        return out;
    }

    get totalSize(): number {
        const offs = this.offsets();
        return offs[offs.length - 1] || 0;
    }

    measureElement(el: HTMLElement | null): void {
        if (!el) return;
        const idx = Number(el.dataset['index']);
        if (Number.isInteger(idx) && idx >= 0 && idx < this.heights.length) {
            const h = el.getBoundingClientRect().height;
            if (h > 0 && Math.abs(h - (this.heights[idx] ?? 0)) > 1) {
                this.heights[idx] = h;
                this.host.requestUpdate();
            }
        }
    }

    private binarySearch(offs: number[], value: number): number {
        let lo = 0,
            hi = offs.length - 2;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if ((offs[mid] ?? 0) <= value) lo = mid;
            else hi = mid - 1;
        }
        return Math.max(0, lo);
    }

    private checkNearEnd(): void {
        const total = this.totalSize;
        const distanceFromEnd = total - (this.scrollTop + (this.containerHeight || DEFAULT_CONTAINER_HEIGHT));
        if (distanceFromEnd < NEAR_END_THRESHOLD) this.onNearEnd();
    }

    scrollToIndex(index: number): void {
        const el = this.getScrollEl();
        if (!el) return;
        const offs = this.offsets();
        el.scrollTop = offs[index] ?? 0;
        this.scrollTop = el.scrollTop;
        this.host.requestUpdate();
    }

    getDistanceFromEnd(): number {
        return this.totalSize - (this.scrollTop + (this.containerHeight || DEFAULT_CONTAINER_HEIGHT));
    }
}
