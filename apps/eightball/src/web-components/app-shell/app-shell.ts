import {
    authQuery,
    authSessionsQuery,
    QueryController,
    serversQuery,
    settingsQuery,
    siteQuery,
} from '../../query/query';
import type { StoredAuthSession } from '../../db/auth';
import type { WireSource } from '../../services/wire-proxy';
import { getHistory, navigate, parseView } from '../../router';
import type { ServerRecord, Settings, SiteResult, Software, ThemeSetting, View } from '../../types';
import { append, element as make, VanillaElement } from '../vanilla-element';
import '../community-list/community-list';
import '../community-view/community-view';
import '../post-list/post-list';
import '../scroll-feed/scroll-feed';
import '../settings-view/settings-view';
import '../wire-view/wire-view';
import 'gateway-umbrella';
import type { AccountMenuHost, MenuAnchor } from 'gateway-umbrella';
import {
    browserWorkbenchDeps,
    logoutWorkbench,
    startWorkbenchLogin,
    takeWorkbenchError,
    workbenchUsername,
} from '../../services/workbench/workbench-auth';
import { syncControls, type ControlsHost } from './app-shell-controls';
import { syncView, type ViewHost } from './app-shell-view';
import styles from './app-shell.css?inline';

type Props = Record<string, unknown>;
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

interface AccountMenuElement extends HTMLElement {
    host: AccountMenuHost | null;
    open: boolean;
    anchor: MenuAnchor | null;
}

export class AppShell extends VanillaElement implements ControlsHost, ViewHost {
    static override styles = { cssText: styles };

    view: View = { kind: 'feed' };
    private readonly settingsController = new QueryController(this, () => settingsQuery());
    private readonly siteController = new QueryController(this, () => {
        const instance = this.settingsController.value.data?.instance;
        return instance ? siteQuery(instance) : { ...siteQuery(''), enabled: false };
    });
    private readonly authController = new QueryController(this, () =>
        authQuery(this.settingsController.value.data?.instance ?? ''),
    );
    private readonly serversController = new QueryController(this, () => serversQuery());
    private readonly sessionsController = new QueryController(this, () => authSessionsQuery());
    private unlisten: (() => void) | null = null;
    private rendered = false;
    controls!: HTMLDivElement;
    viewHost!: HTMLElement;
    private accountMenu!: AccountMenuElement;
    viewChildren = new Map<string, HTMLElement & Props>();
    private wbBusy = false;
    private wbError = '';
    private brandLink!: HTMLAnchorElement;
    private navScroll!: HTMLDivElement;
    private navLeft!: HTMLButtonElement;
    private navRight!: HTMLButtonElement;
    private navResize: ResizeObserver | null = null;

    override connectedCallback(): void {
        super.connectedCallback();
        if (this.rendered && this.navResize && this.navScroll) this.navResize.observe(this.navScroll);
        this.view = parseView(getHistory().location.pathname);
        this.unlisten = getHistory().subscribe(() => {
            this.view = parseView(getHistory().location.pathname);
            this.requestUpdate('view', null);
        });
        const wbError = takeWorkbenchError(browserWorkbenchDeps());
        if (wbError) this.wbError = wbError;
    }
    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.unlisten?.();
        this.unlisten = null;
        this.navResize?.disconnect();
    }

    get settings(): Settings | undefined {
        return this.settingsController.value.data;
    }
    get instance(): string {
        return this.settings?.instance ?? '';
    }
    get software(): Software {
        return this.siteController.value.data?.software ?? 'lemmy';
    }
    get authJwt(): string {
        return this.authController.value.data?.jwt ?? '';
    }
    get loggedIn(): boolean {
        return !!this.authController.value.data;
    }
    get siteData(): SiteResult | undefined {
        return this.siteController.value.data;
    }
    get siteError(): unknown {
        return this.siteController.value.error;
    }
    get siteStatus(): string {
        return this.siteController.value.status;
    }
    get servers(): ServerRecord[] {
        return this.serversController.value.data ?? [];
    }
    get sessions(): StoredAuthSession[] {
        return this.sessionsController.value.data ?? [];
    }
    get wireSources(): WireSource[] {
        const servers = this.servers;
        const byHost = new Map(servers.map((server) => [server.host, server]));
        const sessions = new Map(this.sessions.map((session) => [session.host, session]));
        const selected = this.settings?.wireSources;
        const hosts = selected && selected.length > 0 ? selected : this.instance ? [this.instance] : [];
        return hosts.map((host) => {
            const server = byHost.get(host);
            const software = server?.software ?? (host === this.instance ? this.software : 'unknown');
            const auth = sessions.get(host)?.jwt ?? (host === this.instance ? this.authJwt : '');
            return {
                id: host,
                instance: host,
                software,
                auth,
                label: `${software} · ${host}`,
            };
        });
    }
    refetchSite(): void {
        this.siteController.refetch();
    }

    private readonly scrollNav = (dir: number): void => {
        const SCROLL_STEP = 160;
        const behavior: ScrollBehavior = window.matchMedia(REDUCED_MOTION_QUERY).matches ? 'auto' : 'smooth';
        this.navScroll.scrollBy({ left: dir * SCROLL_STEP, behavior });
    };
    private readonly syncNavScroll = (): void => {
        const node = this.navScroll;
        if (!node) return;
        const max = node.scrollWidth - node.clientWidth;
        const EDGE = 4;
        this.navLeft.style.display = node.scrollLeft > EDGE ? '' : 'none';
        this.navRight.style.display = node.scrollLeft < max - EDGE ? '' : 'none';
    };

    private nav(title: string, kind: View['kind']): HTMLButtonElement {
        const button = make('button', this.view.kind === kind ? 'nav-link active' : 'nav-link', title);
        button.addEventListener('click', () => {
            if (kind === 'sloup' && this.view.kind === 'sloup') {
                const wire = this.viewChildren.get('sloup') as unknown as { refresh?: () => void } | undefined;
                wire?.refresh?.();
                return;
            }
            navigate({ kind } as View);
        });
        return button;
    }

    private readonly onOpenAccount = (event: Event): void => {
        this.accountMenu.anchor = (event as CustomEvent<MenuAnchor>).detail;
        this.accountMenu.open = !this.accountMenu.open;
    };
    private readonly onCloseAccount = (): void => {
        this.accountMenu.open = false;
    };
    private readonly onThemeChange = (theme: ThemeSetting): void => {
        void import('../../mutations').then((m) => m.setTheme(theme));
    };
    private readonly onWorkbenchSignIn = (): void => {
        if (this.wbBusy) return;
        this.wbBusy = true;
        this.wbError = '';
        this.requestUpdate('wb-busy', false);
        void (async (): Promise<void> => {
            try {
                location.assign(await startWorkbenchLogin(browserWorkbenchDeps()));
            } catch (error) {
                this.wbError = error instanceof Error ? error.message : String(error);
                this.wbBusy = false;
                this.requestUpdate('wb-busy', false);
            }
        })();
    };
    private readonly onWorkbenchSignOut = (): void => {
        void (async (): Promise<void> => {
            const ended = await logoutWorkbench(browserWorkbenchDeps());
            this.wbError = ended ? '' : 'Sign-out did not reach the identity server. Try again.';
            this.requestUpdate('wb-signout', null);
        })();
    };

    private syncAccountMenu(): void {
        const deps = browserWorkbenchDeps();
        const username = workbenchUsername(deps);
        const actions: AccountMenuHost['actions'] = [
            { label: 'Settings', glyph: '⚙', run: () => navigate({ kind: 'settings' }) },
        ];
        if (this.wbError)
            actions.unshift({
                label: this.wbError,
                glyph: '⚠',
                run: () => {
                    this.wbError = '';
                    this.requestUpdate('wb-error', '');
                },
            });
        const instanceName = this.instance || 'instance';
        const instanceLabel = this.loggedIn ? 'Instance: ' + instanceName : 'Sign in to ' + instanceName;
        this.accountMenu.host = {
            username,
            theme: (this.settings?.theme ?? 'system') as ThemeSetting,
            onThemeChange: (theme) => this.onThemeChange(theme as ThemeSetting),
            actions,
            bottomActions: [{ label: instanceLabel, glyph: '⇄', run: () => navigate({ kind: 'settings' }) }],
            onSignIn: this.onWorkbenchSignIn,
            onSignOut: this.onWorkbenchSignOut,
        };
    }

    override render(): void {
        if (!this.rendered) {
            const header = make('header', 'topbar');
            const nav = make('nav', 'nav');
            this.brandLink = make('a', 'brand');
            this.brandLink.href = './';
            const logo = document.createElement('img');
            logo.className = 'brand-logo';
            const baseUrl = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
            logo.src = baseUrl + 'favicon.svg';
            logo.alt = '';
            logo.width = 24;
            logo.height = 24;
            logo.setAttribute('aria-hidden', 'true');
            append(this.brandLink, logo, make('span', 'brand-text', 'Eightball'));
            this.navLeft = make('button', 'nav-scroll-btn', '‹');
            this.navLeft.type = 'button';
            this.navLeft.setAttribute('aria-label', 'Scroll menu left');
            this.navLeft.addEventListener('click', () => this.scrollNav(-1));
            this.navScroll = make('div', 'nav-scroll');
            this.navScroll.tabIndex = 0;
            this.navScroll.addEventListener('scroll', this.syncNavScroll);
            this.navRight = make('button', 'nav-scroll-btn', '›');
            this.navRight.type = 'button';
            this.navRight.setAttribute('aria-label', 'Scroll menu right');
            this.navRight.addEventListener('click', () => this.scrollNav(1));
            this.navLeft.style.display = 'none';
            this.navRight.style.display = 'none';
            append(nav, this.brandLink, this.navLeft, this.navScroll, this.navRight);
            const right = make('div', 'topbar-right');
            this.controls = make('div', 'controls');
            const appsButton = document.createElement('wb-apps-button');
            appsButton.setAttribute('current-app', 'eightball');
            this.accountMenu = document.createElement('wb-account-menu') as unknown as AccountMenuElement;
            this.accountMenu.addEventListener('open-account', this.onOpenAccount as EventListener);
            this.accountMenu.addEventListener('close', this.onCloseAccount);
            append(right, this.controls, appsButton, this.accountMenu);
            append(header, nav, right);
            const view = make('main', 'view');
            append(view, make('h1', 'visually-hidden', 'Eightball'));
            this.viewHost = make('div', 'view-host');
            view.appendChild(this.viewHost);
            append(this.renderRoot, header, view);
            this.rendered = true;
            this.navResize = new ResizeObserver(() => this.syncNavScroll());
            this.navResize.observe(this.navScroll);
        }
        this.navScroll.replaceChildren(
            this.nav('Feed', 'feed'),
            this.nav('Sloup', 'sloup'),
            this.nav('Communities', 'communities'),
            this.nav('Settings', 'settings'),
        );
        this.syncNavScroll();
        syncControls(this);
        this.syncAccountMenu();
        syncView(this);
    }
}
customElements.define('eb-app-shell', AppShell);
declare global {
    interface HTMLElementTagNameMap {
        'eb-app-shell': AppShell;
    }
}
