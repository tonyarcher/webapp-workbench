import '../test-setup';
import { expect } from '@esm-bundle/chai';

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
    open: boolean;
    catchUpBudget: number;
    canUndoCatchUp: boolean;
    interesting: boolean;
    strictness: number;
    density: 'comfortable' | 'compact';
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

    it('renders the catch-up select with its current value', () => {
        const el = fixture();
        const select = el.shadowRoot?.querySelector('[aria-label="Catch-up minutes"]') as HTMLSelectElement;
        expect(select.value).to.equal('5');
    });

    it('renders density options and emits the chosen density', () => {
        const el = fixture();
        const select = el.shadowRoot?.querySelector('[aria-label="List density"]') as HTMLSelectElement;
        expect(select.value).to.equal('comfortable');
        const seen: string[] = [];
        el.addEventListener('density-change', (e) => seen.push((e as CustomEvent<string>).detail));
        select.value = 'compact';
        select.dispatchEvent(new Event('change'));
        expect(seen).to.deep.equal(['compact']);
        el.density = 'compact';
        expect((el.shadowRoot?.querySelector('[aria-label="List density"]') as HTMLSelectElement).value).to.equal(
            'compact',
        );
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

    it('shows the Unread only filter in Interesting views and emits its value', () => {
        const el = fixture();
        el.interesting = true;
        const checkbox = Array.from(el.shadowRoot?.querySelectorAll('label.filter') ?? [])
            .find((label) => label.textContent?.includes('Unread only'))
            ?.querySelector('input[type="checkbox"]') as HTMLInputElement;
        expect(checkbox).not.to.equal(null);
        const seen: boolean[] = [];
        el.addEventListener('unread-change', (e) => seen.push((e as CustomEvent<boolean>).detail));
        checkbox.click();
        expect(seen).to.deep.equal([true]);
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
});
