import 'gateway-umbrella';
import { navigate } from '../../packages/core/router';
import { appConfig, resolveIdentityBase } from '../../services/config';
import { getAccessToken } from '../../services/auth';
import { requestAddFeed } from '../../services/feeds/add-feed-intent';
import type { AccountMenuHost, MenuAnchor } from 'gateway-umbrella';

export interface AppShellHeaderHost {
    onSignIn: () => void;
}

export interface SignInNodes {
    header: HTMLElement;
    main: HTMLElement;
    error: HTMLElement;
}

export interface HeaderNodes {
    root: HTMLElement;
    account: HTMLElement & {
        host: AccountMenuHost | null;
        open: boolean;
        anchor: MenuAnchor | null;
    };
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className !== undefined) node.className = className;
    return node;
}

export function display(node: HTMLElement, visible: boolean): void {
    node.style.display = visible ? '' : 'none';
}

function svg(attrs: Record<string, string>, shapes: Array<[string, Record<string, string>]>): SVGElement {
    const root = document.createElementNS(SVG_NS, 'svg');
    for (const [name, value] of Object.entries(attrs)) root.setAttribute(name, value);
    for (const [tag, shape] of shapes) {
        const node = document.createElementNS(SVG_NS, tag);
        for (const [name, value] of Object.entries(shape)) node.setAttribute(name, value);
        root.appendChild(node);
    }
    return root;
}

function logoIcon(): SVGElement {
    return svg({ class: 'logo', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
        ['rect', { x: '1.5', y: '1.5', width: '21', height: '21', rx: '5.5', fill: 'currentColor', opacity: '0.15' }],
        [
            'path',
            { d: 'M8.4 6.5h7.2', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', fill: 'none' },
        ],
        [
            'path',
            { d: 'M12 4.7v1.8', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', fill: 'none' },
        ],
        [
            'path',
            {
                d: 'M16.1 7.6l1.3-1.3',
                stroke: 'currentColor',
                'stroke-width': '2',
                'stroke-linecap': 'round',
                fill: 'none',
            },
        ],
        ['circle', { cx: '12', cy: '13.5', r: '5.5', stroke: 'currentColor', 'stroke-width': '2', fill: 'none' }],
        [
            'path',
            {
                d: 'M12 10.6v2.9l2.1 1.4',
                stroke: 'currentColor',
                'stroke-width': '2',
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round',
                fill: 'none',
            },
        ],
    ]);
}

function brandButton(): HTMLButtonElement {
    const brand = element('button', 'brand-link');
    const heading = element('h1');
    heading.textContent = 'Times Up';
    const sub = element('span', 'sub');
    sub.textContent = 'your feeds, in one place';
    brand.append(logoIcon(), heading, sub);
    brand.addEventListener('click', () => navigate({ kind: 'all' }));
    return brand;
}

function appsButton(): HTMLElement {
    const button = document.createElement('wb-apps-button');
    button.setAttribute('current-app', 'times-up');
    button.setAttribute('identity-base', resolveIdentityBase(appConfig().identityBase, location.origin));
    button.accessTokenProvider = () => getAccessToken();
    return button;
}

export function buildSignIn(host: AppShellHeaderHost): SignInNodes {
    const header = element('header');
    header.appendChild(brandButton());
    header.append(element('div', 'spacer'), appsButton());
    const main = element('main', 'signin');
    const card = element('div', 'signin-card');
    const title = element('h2');
    title.textContent = 'Sign in to read';
    const copy = element('p', 'muted');
    copy.textContent = 'Your feeds live in your account. Sign in with the workbench identity service to continue.';
    const primary = element('button', 'primary');
    primary.textContent = 'Sign in';
    primary.addEventListener('click', () => host.onSignIn());
    const error = element('p', 'error');
    card.append(title, copy, primary, error);
    main.appendChild(card);
    return { header, main, error };
}

export function buildHeader(): HeaderNodes {
    const header = element('header');
    const account = document.createElement('wb-account-menu') as HeaderNodes['account'];
    account.addEventListener('open-account', ((e: CustomEvent<MenuAnchor>) => {
        account.anchor = e.detail;
        account.open = !account.open;
    }) as EventListener);
    account.addEventListener('close', () => {
        account.open = false;
    });
    header.append(brandButton(), element('div', 'spacer'), buildAddFeedButton(), appsButton(), account);
    return { root: header, account };
}

/** Header buttons for the app shell. */
export function buildAddFeedButton(): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'add-feed';
    button.type = 'button';
    button.title = 'Add feed';
    button.setAttribute('aria-label', 'Add feed');
    const plus = document.createElement('span');
    plus.className = 'add-feed-plus';
    plus.textContent = '+';
    const text = document.createElement('span');
    text.className = 'add-feed-text';
    text.textContent = 'Add feed';
    button.append(plus, text);
    button.addEventListener('click', () => requestAddFeed());
    return button;
}
