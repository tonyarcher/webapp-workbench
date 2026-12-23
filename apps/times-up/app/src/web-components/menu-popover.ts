/**
 * Sidebar context menus are popovers in the top layer, not extra rows in the
 * nav. The menu elements already carry the popover styles; this wires their
 * open state to the native API and keeps them inside the viewport. Opening
 * another popover closes this one, and the close event keeps the source-list
 * state in step.
 */
export interface MenuAnchor {
    x: number;
    y: number;
    width?: number;
    height?: number;
}

export interface MenuSize {
    width: number;
    height: number;
}

export interface MenuViewport {
    width: number;
    height: number;
}

/** Where a menu goes and how tall it may grow before it scrolls. */
export interface MenuPlacement {
    left: number;
    top: number;
    maxHeight: number;
}

const GAP = 8;

/**
 * Pick a side with real estate rather than a fixed corner: prefer the anchor's
 * left edge and the space below, flip or right-align when that overflows, and
 * only cap the height (so the menu scrolls) when neither side fits.
 */
export function menuPlacement(anchor: MenuAnchor, size: MenuSize, viewport: MenuViewport): MenuPlacement {
    const anchorRight = anchor.x + (anchor.width ?? 0);
    const anchorTop = anchor.y - (anchor.height ?? 0);

    let left = Math.max(GAP, anchor.x);
    if (left + size.width > viewport.width - GAP) {
        const rightAligned = anchorRight - size.width;
        left = rightAligned >= GAP ? rightAligned : Math.max(GAP, viewport.width - size.width - GAP);
    }

    const belowTop = anchor.y + GAP;
    const spaceBelow = viewport.height - belowTop - GAP;
    const spaceAbove = anchorTop - GAP * 2;
    const aboveTop = anchorTop - GAP - size.height;

    if (size.height <= spaceBelow) return { left, top: belowTop, maxHeight: spaceBelow };
    if (size.height <= spaceAbove) return { left, top: aboveTop, maxHeight: spaceAbove };
    if (spaceBelow >= spaceAbove) return { left, top: belowTop, maxHeight: Math.max(0, spaceBelow) };
    return { left, top: Math.max(GAP, aboveTop), maxHeight: Math.max(0, spaceAbove) };
}

/** Position a shown popover and let it scroll when the space is short. */
export function placePopover(node: HTMLElement, anchor: MenuAnchor): void {
    const placement = menuPlacement(
        anchor,
        { width: node.offsetWidth, height: node.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
    );
    node.style.left = `${placement.left}px`;
    node.style.top = `${placement.top}px`;
    node.style.maxHeight = `${placement.maxHeight}px`;
    node.style.overflowY = 'auto';
}

/** One menu node's popover behavior: anchor, placement, and close wiring. */
export class PopoverMenu {
    private static readonly instances = new WeakMap<HTMLElement, PopoverMenu>();

    private readonly node: HTMLElement;
    private readonly onClose: () => void;
    private anchor: MenuAnchor | null = null;

    private constructor(node: HTMLElement, onClose: () => void) {
        this.node = node;
        this.onClose = onClose;
        if (!node.hasAttribute('popover')) {
            node.setAttribute('popover', 'auto');
            node.addEventListener('beforetoggle', (event) => {
                if ((event as ToggleEvent).newState === 'closed' && node.dataset['showing'] === 'true') {
                    node.dataset['showing'] = 'false';
                    this.onClose();
                }
            });
            window.addEventListener('resize', () => {
                if (node.matches(':popover-open') && this.anchor) placePopover(node, this.anchor);
            });
        }
    }

    /** The controller for a node; the first close callback wins. */
    static forNode(node: HTMLElement, onClose: () => void): PopoverMenu {
        const existing = PopoverMenu.instances.get(node);
        if (existing) return existing;
        const created = new PopoverMenu(node, onClose);
        PopoverMenu.instances.set(node, created);
        return created;
    }

    /**
     * Prefer the button's bottom edge. A repaint during the click can detach the
     * trigger before its rect is read, so fall back to the click coordinates.
     */
    static anchorFromEvent(event: MouseEvent): MenuAnchor {
        const button = event.currentTarget as HTMLElement | null;
        const rect = button?.getBoundingClientRect();
        if (rect && (rect.width > 0 || rect.height > 0)) {
            return { x: rect.left, y: rect.bottom, width: rect.width, height: rect.height };
        }
        return { x: event.clientX, y: event.clientY };
    }

    sync(open: boolean, anchor: MenuAnchor | null): void {
        this.anchor = anchor;
        if (!open) {
            if (this.node.matches(':popover-open')) this.node.hidePopover();
            return;
        }
        if (anchor) this.place(anchor);
    }

    private place(anchor: MenuAnchor): void {
        if (!this.node.matches(':popover-open')) {
            this.node.dataset['showing'] = 'true';
            this.node.showPopover();
        }
        placePopover(this.node, anchor);
    }
}
