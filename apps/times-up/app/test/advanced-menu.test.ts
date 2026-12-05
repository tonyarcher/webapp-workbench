import './test-setup';
import { expect } from '@esm-bundle/chai';
import '../src/web-components/advanced-menu/advanced-menu';

type AdvancedMenuElement = HTMLElement & {
    pageSize: number;
    catchUpBudget: number;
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

    it('renders page size and catch-up budget selects with current values', () => {
        const el = fixture();
        el.pageSize = 100;
        el.catchUpBudget = 15;
        const selects = el.shadowRoot?.querySelectorAll('select');
        expect(selects?.length).to.equal(2);
        expect(selects?.[0]?.value).to.equal('100');
        expect(selects?.[1]?.value).to.equal('15');
        expect(selects?.[0]?.getAttribute('aria-label')).to.equal('Articles shown at a time');
        expect(selects?.[1]?.getAttribute('aria-label')).to.equal('Catch-up minutes');
    });

    it('emits page-size-change with the numeric detail', () => {
        const el = fixture();
        const seen: number[] = [];
        el.addEventListener('page-size-change', (e) => seen.push((e as CustomEvent<number>).detail));
        const select = el.shadowRoot?.querySelectorAll('select')[0] as HTMLSelectElement;
        select.value = '500';
        select.dispatchEvent(new Event('change'));
        expect(seen).to.deep.equal([500]);
    });

    it('emits catchup-budget-change with the numeric detail', () => {
        const el = fixture();
        const seen: number[] = [];
        el.addEventListener('catchup-budget-change', (e) => seen.push((e as CustomEvent<number>).detail));
        const select = el.shadowRoot?.querySelectorAll('select')[1] as HTMLSelectElement;
        select.value = '30';
        select.dispatchEvent(new Event('change'));
        expect(seen).to.deep.equal([30]);
    });
});
