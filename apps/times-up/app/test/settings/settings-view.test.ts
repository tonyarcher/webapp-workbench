// The settings search, in a real DOM: it filters the index, its results are
// links to a tab, and activating one focuses the actual control rather than
// just changing the tab.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/settings-view/settings-view';
import type { SettingsView } from '../../src/web-components/settings-view/settings-view';

function deepActiveElement(): HTMLElement | null {
    let element: Element | null = document.activeElement;
    while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    return element instanceof HTMLElement ? element : null;
}

function searchInput(el: SettingsView): HTMLInputElement {
    return el.shadowRoot!.querySelector<HTMLInputElement>('#settings-search-input')!;
}

function results(el: SettingsView): HTMLAnchorElement[] {
    return Array.from(el.shadowRoot!.querySelectorAll<HTMLAnchorElement>('.results a'));
}

function type(el: SettingsView, value: string): void {
    const input = searchInput(el);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

describe('settings search', () => {
    let el: SettingsView | undefined;

    beforeEach(() => {
        localStorage.clear();
    });

    afterEach(() => {
        el?.remove();
        el = undefined;
    });

    it('filters the index and jumps to the control on the same tab', async () => {
        el = document.createElement('settings-view') as SettingsView;
        document.body.append(el);
        type(el, 'reader font');
        const links = results(el);
        expect(links.length).to.be.greaterThan(0);
        expect(links[0]!.textContent).to.equal('Reader font');
        expect(links[0]!.getAttribute('href')).to.equal('#/settings');
        links[0]!.click();
        await nextFrame();
        expect(deepActiveElement()?.getAttribute('data-focus-key')).to.equal('select:Font');
        // The jump clears the query, so the list is closed again.
        expect(el.shadowRoot!.querySelector('#settings-results')!.hasAttribute('hidden')).to.equal(true);
    });
});
