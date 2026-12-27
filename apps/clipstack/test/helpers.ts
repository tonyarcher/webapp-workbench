import type { ClipLink } from '../src/types';

/** Renders are batched in a microtask; two frames also cover nested sync renders. */
export async function settle(): Promise<void> {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

export function link(id: string, overrides: Partial<ClipLink> = {}): ClipLink {
    return {
        id,
        url: `https://www.tiktok.com/@user/video/${id}`,
        provider: 'tiktok',
        ...overrides,
    };
}

export function shadow<T extends Element = Element>(host: Element, selector: string): T | null {
    return (host as HTMLElement).shadowRoot?.querySelector(selector) as T | null;
}

/** Finds an element inside cs-sidebar-shell's nested shadow roots. */
export function deepShadow<T extends Element = Element>(host: Element, selector: string): T | null {
    const shell = shadow(host, 'cs-sidebar-shell');
    if (!shell) return null;
    return deep<T>(shell, selector);
}

function deep<T extends Element = Element>(root: Element, selector: string): T | null {
    const shadowRoot = (root as HTMLElement).shadowRoot;
    const direct = shadowRoot?.querySelector(selector) as T | null;
    if (direct) return direct;
    const children = shadowRoot ? Array.from(shadowRoot.children) : Array.from(root.children);
    for (const child of children) {
        const found = deep<T>(child, selector);
        if (found) return found;
    }
    return null;
}

export function shadowAll<T extends Element = Element>(host: Element, selector: string): T[] {
    return Array.from((host as HTMLElement).shadowRoot?.querySelectorAll(selector) ?? []) as T[];
}

export function waitForEvent<T extends Event>(target: EventTarget, name: string): Promise<T> {
    return new Promise((resolve) => {
        target.addEventListener(name, (event) => resolve(event as T), { once: true });
    });
}

export function waitMs(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
