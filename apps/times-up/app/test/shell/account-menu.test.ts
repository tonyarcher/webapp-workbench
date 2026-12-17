import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { applyTheme, getTheme } from '../../src/packages/core/theme';
import type { AccountMenuHost, WbAccountMenu } from 'gateway-umbrella';
import 'gateway-umbrella';

function trigger(menu: WbAccountMenu): HTMLButtonElement {
    return menu.shadowRoot!.querySelector<HTMLButtonElement>('.chip')!;
}

function wireToggle(menu: WbAccountMenu): () => number {
    let opens = 0;
    menu.addEventListener('close', () => {
        menu.open = false;
    });
    menu.addEventListener('open-account', (event) => {
        opens += 1;
        menu.anchor = (event as CustomEvent<{ x: number; y: number }>).detail;
        menu.open = !menu.open;
    });
    return () => opens;
}

function themeButton(menu: WbAccountMenu, label: string): HTMLButtonElement {
    const button = Array.from(menu.shadowRoot!.querySelectorAll<HTMLButtonElement>('.action')).find((node) =>
        node.textContent?.includes(label),
    );
    expect(button, label).not.to.equal(undefined);
    return button!;
}

function setHost(menu: WbAccountMenu, extra: Partial<AccountMenuHost> = {}): void {
    menu.host = {
        username: 'reader',
        theme: getTheme(),
        currentTheme: () => getTheme(),
        themeOptions: [
            { value: 'light', label: 'Light', glyph: '☀' },
            { value: 'dark', label: 'Dark', glyph: '◐' },
            { value: 'oled', label: 'Lights Out', glyph: '●' },
        ],
        onThemeChange: (theme) => {
            applyTheme(theme as 'light' | 'dark' | 'oled');
        },
        actions: [
            { label: 'Settings', glyph: '⚙', run: () => {} },
            { label: 'Commands', glyph: '⌘', run: () => {} },
            { label: 'Keyboard shortcuts', glyph: '?', run: () => {} },
        ],
        onSignOut: () => {},
        ...extra,
    };
}

describe('account menu theme choices', () => {
    let menu: WbAccountMenu;

    beforeEach(() => {
        localStorage.clear();
        document.documentElement.dataset['theme'] = 'light';
        menu = document.createElement('wb-account-menu') as WbAccountMenu;
        setHost(menu);
        document.body.append(menu);
        menu.open = true;
    });

    afterEach(() => {
        menu.remove();
        localStorage.clear();
        document.documentElement.dataset['theme'] = 'light';
    });

    it('anchors to the profile chip instead of the click coordinates', () => {
        menu.open = false;
        const anchors: Array<{ x: number; y: number }> = [];
        menu.addEventListener('open-account', (event) => {
            anchors.push((event as CustomEvent<{ x: number; y: number }>).detail);
            menu.open = true;
        });
        trigger(menu).dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 20 }));
        menu.open = false;
        trigger(menu).dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 300, clientY: 400 }));
        expect(anchors).to.have.length(2);
        expect(anchors[0]).to.deep.equal(anchors[1]);
    });

    it('closes when the profile chip is clicked a second time', () => {
        menu.open = false;
        wireToggle(menu);
        trigger(menu).click();
        expect(menu.open).to.equal(true);
        trigger(menu).click();
        expect(menu.open).to.equal(false);
    });

    it('does not reopen when native light-dismiss runs before the second click', async () => {
        menu.open = false;
        const opens = wireToggle(menu);
        trigger(menu).click();
        expect(menu.open).to.equal(true);
        const secondClick = trigger(menu);
        secondClick.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        menu.shadowRoot!.querySelector<HTMLElement>('.menu')!.hidePopover();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        secondClick.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(menu.open).to.equal(false);
        expect(opens()).to.equal(1);
    });

    it('shows Light, Dark, and Lights Out with the current theme selected', () => {
        applyTheme('dark');
        menu.open = false;
        menu.open = true;
        expect(themeButton(menu, 'Light').getAttribute('aria-pressed')).to.equal('false');
        expect(themeButton(menu, 'Dark').getAttribute('aria-pressed')).to.equal('true');
        expect(themeButton(menu, 'Lights Out').getAttribute('aria-pressed')).to.equal('false');
    });

    it('does not show the System theme option', () => {
        const labels = Array.from(menu.shadowRoot!.querySelectorAll<HTMLButtonElement>('.action')).map(
            (node) => node.textContent?.trim() ?? '',
        );
        expect(labels.some((label) => label.includes('System'))).to.equal(false);
    });

    it('updates pressed state after change without touching host', () => {
        themeButton(menu, 'Dark').click();
        menu.open = false;
        menu.open = true;
        expect(themeButton(menu, 'Dark').getAttribute('aria-pressed')).to.equal('true');
        expect(themeButton(menu, 'Light').getAttribute('aria-pressed')).to.equal('false');
    });

    it('applies and persists each theme from the menu', () => {
        for (const [label, value] of [
            ['Dark', 'dark'],
            ['Lights Out', 'oled'],
            ['Light', 'light'],
        ] as const) {
            themeButton(menu, label).click();
            expect(document.documentElement.dataset['theme']).to.equal(value);
            expect(localStorage.getItem('times-up:theme')).to.equal(value);
            menu.open = false;
            menu.open = true;
            expect(themeButton(menu, label).getAttribute('aria-pressed')).to.equal('true');
        }
    });
});

describe('account menu account switching', () => {
    let menu: WbAccountMenu;

    beforeEach(() => {
        localStorage.clear();
        menu = document.createElement('wb-account-menu') as WbAccountMenu;
        document.body.append(menu);
        menu.open = true;
    });

    afterEach(() => {
        menu.remove();
        localStorage.clear();
    });

    it('shows other saved accounts and add account', () => {
        setHost(menu, {
            username: 'alice',
            accounts: [
                { id: 'a', username: 'alice' },
                { id: 'b', username: 'bob' },
            ],
            activeAccountId: 'a',
            onSignOutAll: () => {},
            onAddAccount: () => {},
            onSwitchAccount: () => {},
        });
        menu.open = false;
        menu.open = true;
        const labels = Array.from(menu.shadowRoot!.querySelectorAll<HTMLButtonElement>('.action')).map(
            (node) => node.textContent?.trim() ?? '',
        );
        expect(labels.some((label) => label.includes('bob'))).to.equal(true);
        expect(labels.some((label) => label.includes('Add account'))).to.equal(true);
        expect(labels.some((label) => label.includes('Sign out of all accounts'))).to.equal(true);
    });

    it('switches to another saved account', () => {
        let switched = '';
        setHost(menu, {
            username: 'alice',
            accounts: [
                { id: 'a', username: 'alice' },
                { id: 'b', username: 'bob' },
            ],
            activeAccountId: 'a',
            onSignOutAll: () => {},
            onAddAccount: () => {},
            onSwitchAccount: (id) => {
                switched = id;
            },
        });
        menu.open = false;
        menu.open = true;
        const bob = Array.from(menu.shadowRoot!.querySelectorAll<HTMLButtonElement>('.action')).find((node) =>
            node.textContent?.includes('bob'),
        );
        bob!.click();
        expect(switched).to.equal('b');
    });
});
