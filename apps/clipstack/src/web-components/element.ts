/**
 * Minimal reactive custom-element base for clipstack's local `cs-*` screens.
 * No template engine and no Lit dependency: a shadow root, one style sheet,
 * batched renders, and a changed-property map with old values.
 */
import { paint } from './dom';

export abstract class ClipElement extends HTMLElement {
    static styles = '';

    protected readonly root: ShadowRoot;
    private readonly css: { cssText: string };
    private readonly dirty = new Map<string, unknown>();
    private scheduled = false;

    constructor() {
        super();
        this.root = this.attachShadow({ mode: 'open' });
        this.css = { cssText: (this.constructor as typeof ClipElement).styles };
    }

    connectedCallback(): void {
        this.schedule();
    }

    disconnectedCallback(): void {}

    /** Record a changed property and batch a render. Keeps the first old value. */
    protected invalidate(name: string, oldValue: unknown): void {
        if (!this.dirty.has(name)) this.dirty.set(name, oldValue);
        this.schedule();
    }

    protected setContent(...nodes: Array<Node | null>): void {
        paint(this, this.css, ...nodes);
    }

    private schedule(): void {
        if (this.scheduled) return;
        this.scheduled = true;
        queueMicrotask(() => {
            this.scheduled = false;
            if (!this.isConnected) return;
            const changed = new Map(this.dirty);
            this.dirty.clear();
            this.willUpdate(changed);
            this.render();
            this.updated(changed);
        });
    }

    protected willUpdate(_changed: ReadonlyMap<string, unknown>): void {}
    protected updated(_changed: ReadonlyMap<string, unknown>): void {}
    protected abstract render(): void;
}
