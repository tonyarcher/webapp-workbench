import '../test-setup';
import { expect } from '@esm-bundle/chai';

const LARGE_PAGE_SIZE = 500;
const PAGE_SIZE = 100;
import '../../src/web-components/advanced-menu/advanced-menu';

type AdvancedMenuElement = HTMLElement & {
    pageSize: number;
    open: boolean;
};

describe('advanced-menu display section', () => {
    let menu: AdvancedMenuElement | undefined;

    afterEach(() => {
        menu?.remove();
        menu = undefined;
    });

    function fixture(): AdvancedMenuElement {
        const el = document.createElement('advanced-menu') as AdvancedMenuElement;
        document.body.append(el);
        menu = el;
        return el;
    }

    it('renders only the page-size select with its current value', () => {
        const el = fixture();
        el.pageSize = PAGE_SIZE;
        const selects = el.shadowRoot?.querySelectorAll('select');
        expect(selects?.length).to.equal(1);
        expect(selects?.[0]?.value).to.equal('100');
        expect(selects?.[0]?.getAttribute('aria-label')).to.equal('Articles shown at a time');
        // Catch-up minutes live beside the Catch me up button in the toolbar, not here.
        expect(el.shadowRoot?.querySelector('[aria-label="Catch-up minutes"]')).to.equal(null);
    });

    it('emits page-size-change with the numeric detail', () => {
        const el = fixture();
        const seen: number[] = [];
        el.addEventListener('page-size-change', (e) => seen.push((e as CustomEvent<number>).detail));
        const select = el.shadowRoot?.querySelectorAll('select')[0] as HTMLSelectElement;
        select.value = '500';
        select.dispatchEvent(new Event('change'));
        expect(seen).to.deep.equal([LARGE_PAGE_SIZE]);
    });
});
