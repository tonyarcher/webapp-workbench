/**
 * Minimal reactive custom-element base for this package. It replaces LitElement
 * with the few things these components actually use: a shadow root, a style
 * sheet injected once, batched updates, and a changed-property map with old
 * values. No template engine and no Lit dependency.
 */
export abstract class VscElement extends HTMLElement {
    static styles = '';
    static observedAttributes: string[] = [];

    protected readonly root: ShadowRoot;
    private readonly styleNode: HTMLStyleElement | null;
    private readonly dirty = new Map<string, unknown>();
    private scheduled = false;

    constructor() {
        super();
        this.root = this.attachShadow({ mode: 'open' });
        const css = (this.constructor as typeof VscElement).styles;
        if (css) {
            const style = document.createElement('style');
            style.textContent = css;
            this.root.appendChild(style);
            this.styleNode = style;
        } else {
            this.styleNode = null;
        }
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

    protected setContent(...nodes: Node[]): void {
        if (this.styleNode) this.root.replaceChildren(this.styleNode, ...nodes);
        else this.root.replaceChildren(...nodes);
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
