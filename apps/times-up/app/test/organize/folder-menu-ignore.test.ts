import '../test-setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/folder-menu/folder-menu';

describe('FolderMenu analytics exclusion', () => {
    let menu: HTMLElement | undefined;

    afterEach(() => {
        menu?.remove();
        menu = undefined;
    });

    function makeMenu(ignored: boolean): HTMLInputElement {
        menu = document.createElement('folder-menu');
        document.body.append(menu);
        Object.assign(menu, {
            folder: { id: 'folder-1', title: 'Politics' },
            open: true,
            anchor: { x: 40, y: 40 },
            ignored,
        });
        const labels = [...(menu.shadowRoot?.querySelectorAll('label.action') ?? [])];
        const target = labels.find((label) => label.textContent?.includes('Exclude from analytics'));
        const box = target?.querySelector('input');
        expect(box, 'exclude folder checkbox').to.not.equal(null);
        return box as HTMLInputElement;
    }

    it('reflects the ignored state and dispatches ignore on change', () => {
        const box = makeMenu(true);
        expect(box.checked).to.equal(true);
        let fired = 0;
        menu?.addEventListener('ignore', () => {
            fired += 1;
        });
        box.checked = false;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        expect(fired).to.equal(1);
    });

    it('renders unchecked when the folder is not excluded', () => {
        const box = makeMenu(false);
        expect(box.checked).to.equal(false);
    });
});
