import '../test-setup';
import { expect } from '@esm-bundle/chai';

const LARGE_PAGE_SIZE = 500;
const PAGE_SIZE = 100;
const ITEMS = ['a', 'b', 'c', 'd'];
const FIRST = 0;
const SECOND = 1;
const THIRD = 2;
const LAST = ITEMS.length - 1;
const OUTSIDE = -1;
const NONE = 0;
const STRICTNESS = 75;
const LOWER_STRICTNESS = 25;
import { nextItemIndex } from '../../src/web-components/advanced-menu/advanced-menu';
import '../../src/web-components/advanced-menu/advanced-menu';

type AdvancedMenuElement = HTMLElement & {
    pageSize: number;
    open: boolean;
    catchUpBudget: number;
    canUndoCatchUp: boolean;
    interesting: boolean;
    strictness: number;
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

    it('renders the page-size and catch-up selects with their current values', () => {
        const el = fixture();
        el.pageSize = PAGE_SIZE;
        const selects = el.shadowRoot?.querySelectorAll('select');
        expect(selects?.length).to.equal(2);
        expect(selects?.[0]?.value).to.equal('100');
        expect(selects?.[0]?.getAttribute('aria-label')).to.equal('Articles shown at a time');
        expect(selects?.[1]?.getAttribute('aria-label')).to.equal('Catch-up minutes');
        expect(selects?.[1]?.value).to.equal('5');
    });

    it('renders the Interesting section only when interesting is on and emits its value', () => {
        const el = fixture();
        expect(el.shadowRoot?.querySelector('[aria-label="Interesting selectivity"]')).to.equal(null);
        el.interesting = true;
        el.strictness = STRICTNESS;
        const range = el.shadowRoot?.querySelector('[aria-label="Interesting selectivity"]') as HTMLInputElement;
        expect(range.value).to.equal(String(STRICTNESS));
        const seen: number[] = [];
        el.addEventListener('strictness-change', (e) => seen.push((e as CustomEvent<number>).detail));
        range.value = String(LOWER_STRICTNESS);
        range.dispatchEvent(new Event('change'));
        expect(seen).to.deep.equal([LOWER_STRICTNESS]);
    });

    it('computes the next focused item for navigation keys', () => {
        expect(nextItemIndex(OUTSIDE, ITEMS.length, 'ArrowDown')).to.equal(FIRST);
        expect(nextItemIndex(FIRST, ITEMS.length, 'ArrowDown')).to.equal(SECOND);
        expect(nextItemIndex(LAST, ITEMS.length, 'ArrowDown')).to.equal(FIRST);
        expect(nextItemIndex(FIRST, ITEMS.length, 'ArrowUp')).to.equal(LAST);
        expect(nextItemIndex(THIRD, ITEMS.length, 'Home')).to.equal(FIRST);
        expect(nextItemIndex(THIRD, ITEMS.length, 'End')).to.equal(LAST);
        expect(nextItemIndex(FIRST, NONE, 'ArrowDown')).to.equal(null);
        expect(nextItemIndex(FIRST, ITEMS.length, 'Tab')).to.equal(null);
    });

    it('emits catch-up events from the catch-up section', () => {
        const el = fixture();
        el.canUndoCatchUp = true;
        const seen: string[] = [];
        el.addEventListener('catch-up', () => seen.push('run'));
        el.addEventListener('undo-catch-up', () => seen.push('undo'));
        el.addEventListener('catch-up-budget-change', (e) => seen.push(`budget:${(e as CustomEvent<number>).detail}`));
        const buttons = Array.from(el.shadowRoot?.querySelectorAll('button') ?? []);
        (buttons.find((b) => b.textContent === 'Catch me up') as HTMLButtonElement).click();
        (buttons.find((b) => b.textContent === 'Undo catch-up') as HTMLButtonElement).click();
        const select = el.shadowRoot?.querySelector('[aria-label="Catch-up minutes"]') as HTMLSelectElement;
        select.value = '30';
        select.dispatchEvent(new Event('change'));
        expect(seen).to.deep.equal(['run', 'undo', 'budget:30']);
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
