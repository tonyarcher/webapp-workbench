import { expect } from '@esm-bundle/chai';
import '../src/web-components/sidebar-shell/sidebar-shell';
import { deepShadow, link, settle, shadow, waitForEvent } from './helpers';

async function mount(): Promise<any> {
    const shell = document.createElement('cs-sidebar-shell') as any;
    shell.items = [link('111111'), link('222222')];
    document.body.appendChild(shell);
    await settle();
    return shell;
}

describe('cs-sidebar-shell', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => document.querySelectorAll('cs-sidebar-shell').forEach((node) => node.remove()));

    it('toggles pin state and emits sidebar-state', async () => {
        const shell = await mount();
        const toggle = shadow(shell, '.toggle') as HTMLButtonElement;
        const drawer = shadow(shell, '.drawer') as HTMLElement;
        expect(deepShadow(shell, '.close'), 'no close button').to.equal(null);

        const pinned = waitForEvent(shell, 'sidebar-state');
        toggle.click();
        const detail = ((await pinned) as CustomEvent).detail;
        expect(detail.pinned).to.equal(true);
        expect(detail.open).to.equal(true);
        await settle();
        expect(drawer.classList.contains('open')).to.equal(true);
        expect(toggle.getAttribute('aria-pressed')).to.equal('true');
        shell.remove();
    });

    it('resizes with the keyboard handle', async () => {
        const shell = await mount();
        const handle = shadow(shell, '.handle') as HTMLElement;
        expect(handle.getAttribute('role')).to.equal('separator');

        const start = shell.width;
        handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await settle();
        expect(shell.width).to.be.greaterThan(start);
        handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        await settle();
        expect(shell.width).to.equal(start);
        shell.remove();
    });
});
