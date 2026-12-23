// The folder menu no longer carries an Interesting toggle: membership lives
// in the sidebar Interesting section's include list.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/folder-menu/folder-menu';

describe('folder-menu', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('emits the hide-read checkbox as a boolean, so off is off', () => {
        const menu = document.createElement('folder-menu') as HTMLElement & {
            folder: { id: string; title: string };
            open: boolean;
            unreadOnly: boolean;
        };
        document.body.append(menu);
        menu.folder = { id: 'f1', title: 'Tech' };
        menu.unreadOnly = true;
        menu.open = true;
        const seen: unknown[] = [];
        menu.addEventListener('unread-only-change', (e) => seen.push((e as CustomEvent).detail));
        const box = menu.shadowRoot?.querySelector<HTMLInputElement>('input[type="checkbox"]');
        expect(box?.checked).to.equal(true);
        box!.click();
        expect(seen).to.deep.equal([false]);
    });

    it('offers no Interesting toggle', () => {
        const menu = document.createElement('folder-menu') as HTMLElement & {
            folder: { id: string; title: string };
            open: boolean;
        };
        document.body.append(menu);
        menu.folder = { id: 'f1', title: 'Tech' };
        menu.open = true;
        const text = menu.shadowRoot?.textContent ?? '';
        expect(text).to.include('Refresh folder');
        expect(text).not.to.include('Interesting');
    });
});
