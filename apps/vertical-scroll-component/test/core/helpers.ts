import type { ScrollItem } from '../../src/types';

/** Renders are batched in a microtask; two frames also cover nested sync renders. */
export async function settle(): Promise<void> {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

export function item(id: number, overrides: Partial<ScrollItem> = {}): ScrollItem {
    return { id, title: `Item ${id}`, ...overrides };
}

export function feed(count: number, overrides: (index: number) => Partial<ScrollItem> = () => ({})): ScrollItem[] {
    return Array.from({ length: count }, (_, index) => item(index, overrides(index)));
}

export function shadow<T extends Element = Element>(host: Element, selector: string): T | null {
    return (host as HTMLElement).shadowRoot?.querySelector(selector) as T | null;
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
