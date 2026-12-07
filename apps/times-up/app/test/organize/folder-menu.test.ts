// The folder menu no longer carries an Interesting toggle: membership lives
// in the sidebar Interesting section's include list.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/folder-menu/folder-menu';

describe('folder-menu', () => {
    afterEach(() => {
        document.body.replaceChildren();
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

    it('hides the popover when closed', () => {
        const menu = document.createElement('folder-menu') as HTMLElement & {
            folder: { id: string; title: string };
            open: boolean;
            anchor: { x: number; y: number } | null;
        };
        document.body.append(menu);
        menu.folder = { id: 'f1', title: 'Tech' };
        menu.open = true;
        menu.anchor = { x: 1, y: 1 };
        const node = menu.shadowRoot?.querySelector('.menu');
        expect(node?.matches(':popover-open')).to.equal(true);
        menu.open = false;
        expect(node?.matches(':popover-open')).to.equal(false);
        expect(node?.textContent).to.equal('');
    });
});
