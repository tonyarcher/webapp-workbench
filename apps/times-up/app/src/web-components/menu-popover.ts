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
}

const GAP = 8;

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
                if (node.matches(':popover-open') && this.anchor) this.place(this.anchor);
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
        if (rect && (rect.width > 0 || rect.height > 0)) return { x: rect.left, y: rect.bottom };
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

    /** Measure the shown popover, then clamp or flip it into the viewport. */
    private place(anchor: MenuAnchor): void {
        const node = this.node;
        if (!node.matches(':popover-open')) {
            node.dataset['showing'] = 'true';
            node.showPopover();
        }
        const width = node.offsetWidth;
        const height = node.offsetHeight;
        const maxX = Math.max(GAP, window.innerWidth - width - GAP);
        const maxY = Math.max(GAP, window.innerHeight - height - GAP);
        const below = anchor.y + GAP;
        const above = anchor.y - height - GAP;
        const y = below + height <= window.innerHeight - GAP ? below : Math.min(above, maxY);
        node.style.left = `${Math.min(Math.max(GAP, anchor.x), maxX)}px`;
        node.style.top = `${Math.max(GAP, Math.min(y, maxY))}px`;
    }
}
