import 'gateway-umbrella';
import { navigate } from '../../packages/core/router';
import { attachBoardId, attachClusterId, attachEntityKey, attachSharedToken } from './app-shell-attach';
import { applyTheme, getTheme } from '../../packages/core/theme';
import type { SharedLink } from '../../services/export/shared-links';
import { dismissToast, type ToastNotice } from '../../services/platform/toast';
import { MAX_ARTICLE_PANEL_WIDTH, MIN_ARTICLE_PANEL_WIDTH } from './article-panel-settings';
import type { Article, SettingsSection, View } from '../../packages/core/types';

/**
 * State and handlers the shell DOM reads. The element passes itself, so every
 * assignment (dialogs, toasts) goes back through its setters.
 */
export interface AppShellRenderHost {
    authed: boolean;
    route: View;
    article: Article | null;
    readContext: { items: Article[]; index: number } | null;
    deepLinkArticleId: string | null;
    shortcutsOpen: boolean;
    paletteOpen: boolean;
    paletteCommands: unknown[];
    resume: { view: string; id: string } | null;
    username: string | null;
    accounts: Array<{ id: string; username: string }>;
    activeAccountId: string | null;
    authError: string;
    toasts: ToastNotice[];
    articleWidth: number;
    onOpenArticle: (e: Event) => void;
    onOpenClusterMember: (e: Event) => void;
    closeArticle: (dismissed?: boolean) => void;
    onArticleResizeStart: (e: PointerEvent) => void;
    onArticleResizeMove: (e: PointerEvent) => void;
    onArticleResizeEnd: (e: PointerEvent) => void;
    onArticleResizeKey: (e: KeyboardEvent) => void;
    onSignIn: () => void;
    onSignOut: () => void;
    onSignOutAll: () => void;
    onAddAccount: () => void;
    onSwitchAccount: (id: string) => void;
    onShowShortcuts: () => void;
    openPalette: () => void;
    onRunCommand: (e: Event) => void;
    onAskCommand: (e: Event) => void;
}

interface DialogElement extends HTMLElement {
    open: boolean;
}
interface PaletteElement extends DialogElement {
    commands: unknown[];
}
interface ArticleListElement extends HTMLElement {
    view: View;
    active: boolean;
    resumeArticleId: string | null;
    deepLinkArticleId: string | null;
}
interface SettingsViewElement extends HTMLElement {
    section: SettingsSection;
}
interface SharedViewElement extends HTMLElement {
    link: SharedLink | null;
}
interface ArticleViewElement extends HTMLElement {
    article: Article | null;
    relatedLibrary: Article[];
}

import { buildHeader, buildSignIn, display, element } from './app-shell-header';
import type { HeaderNodes, SignInNodes } from './app-shell-header';

const VIEW_TAGS: Record<View['kind'], string> = {
    all: 'article-list',
    folder: 'article-list',
    interesting: 'article-list',
    feed: 'article-list',
    brief: 'brief-view',
    today: 'today-view',
    alerts: 'alerts-view',
    frontpage: 'newspaper-view',
    focus: 'focus-view',
    settings: 'settings-view',
    saved: 'saved-view',
    shared: 'shared-view',
    backgrounder: 'backgrounder-view',
    listen: 'listen-view',
    notes: 'notes-view',
    coverage: 'coverage-view',
    ask: 'ask-view',
    health: 'health-view',
    boards: 'boards-view',
    board: 'board-view',
    storyline: 'storyline-view',
    explore: 'explorer-view',
    entities: 'entities-view',
    dossier: 'dossier-view',
    'shared-board': 'shared-board-view',
    search: 'article-list',
};
interface DialogNodes {
    shortcuts: DialogElement;
    palette: PaletteElement;
    toasts: HTMLElement;
}

function buildDialogs(host: AppShellRenderHost): DialogNodes {
    const shortcuts = document.createElement('shortcuts-dialog') as DialogElement;
    const palette = document.createElement('command-palette') as PaletteElement;
    shortcuts.addEventListener('close', () => {
        host.shortcutsOpen = false;
    });
    palette.addEventListener('close', () => {
        host.paletteOpen = false;
    });
    palette.addEventListener('run', host.onRunCommand);
    palette.addEventListener('ask', host.onAskCommand);
    const toasts = element('div', 'toasts');
    toasts.setAttribute('role', 'status');
    return { shortcuts, palette, toasts };
}

/**
 * Builds the shell's DOM once and then updates it in place. The active main
 * view, the overlay, and the dialogs keep their element instances across
 * unrelated state changes, so list scroll position and dialog state survive
 * toasts, an open article, and a route change within the same view kind.
 */
export class ShellDom {
    private readonly host: AppShellRenderHost;
    private readonly signIn: SignInNodes;
    private readonly header: HeaderNodes;
    private readonly layout: HTMLElement;
    private readonly sourceList: HTMLElement & { view: View };
    private readonly main: HTMLElement;
    private readonly dialogs: DialogNodes;

    private authedShown: boolean | null = null;
    private view: HTMLElement | null = null;
    private viewKey = '';
    private overlay: HTMLElement | null = null;
    private panel: HTMLElement | null = null;
    private handle: HTMLElement | null = null;
    private articleView: ArticleViewElement | null = null;
    private toastKey = '';

    constructor(shadow: ShadowRoot, host: AppShellRenderHost) {
        this.host = host;
        this.signIn = buildSignIn(host);
        this.header = buildHeader(host);
        this.sourceList = document.createElement('source-list') as HTMLElement & { view: View };
        this.main = element('main');
        this.layout = element('div', 'layout');
        this.layout.append(this.sourceList, this.main);
        this.dialogs = buildDialogs(host);
        shadow.append(
            this.signIn.header,
            this.signIn.main,
            this.header.root,
            this.layout,
            this.dialogs.shortcuts,
            this.dialogs.palette,
            this.dialogs.toasts,
        );
    }

    connect(): void {
        this.header.resizeObserver.observe(this.header.root);
    }

    disconnect(): void {
        this.header.resizeObserver.disconnect();
    }

    render(): void {
        const host = this.host;
        this.showAuthed(host.authed);
        if (!host.authed) {
            this.signIn.error.textContent = host.authError;
            display(this.signIn.error, host.authError !== '');
            return;
        }
        this.renderHeader();
        this.renderMain();
        this.renderOverlay();
        this.renderToasts();
        this.renderDialogs();
    }

    private showAuthed(authed: boolean): void {
        if (this.authedShown === authed) return;
        this.authedShown = authed;
        display(this.signIn.header, !authed);
        display(this.signIn.main, !authed);
        const shell = [
            this.header.root,
            this.layout,
            this.dialogs.shortcuts,
            this.dialogs.palette,
            this.dialogs.toasts,
        ];
        for (const node of shell) display(node, authed);
        if (!authed) this.unmountView();
    }

    /** Drop the signed-in content, as the sign-in template branch used to. */
    private unmountView(): void {
        this.view?.remove();
        this.view = null;
        this.viewKey = '';
        this.removeOverlay();
    }

    private renderHeader(): void {
        this.header.account.host = {
            username: this.host.username,
            accounts: this.host.accounts,
            activeAccountId: this.host.activeAccountId,
            theme: getTheme(),
            currentTheme: () => getTheme(),
            themeOptions: [
                { value: 'light', label: 'Light', glyph: '☀' },
                { value: 'dark', label: 'Dark', glyph: '◐' },
                { value: 'oled', label: 'Lights Out', glyph: '●' },
            ],
            onThemeChange: (theme) => {
                const next = theme as 'light' | 'dark' | 'oled';
                applyTheme(next);
                if (this.header.account.host) {
                    this.header.account.host = { ...this.header.account.host, theme: next };
                }
            },
            actions: [
                { label: 'Settings', glyph: '⚙', run: () => navigate({ kind: 'settings', section: 'general' }) },
                { label: 'Commands', glyph: '⌘', run: () => this.host.openPalette() },
                { label: 'Keyboard shortcuts', glyph: '?', run: () => this.host.onShowShortcuts() },
            ],
            onSignOut: () => this.host.onSignOut(),
            onSignOutAll: () => this.host.onSignOutAll(),
            onAddAccount: () => this.host.onAddAccount(),
            onSwitchAccount: (id) => this.host.onSwitchAccount(id),
        };
    }

    private renderMain(): void {
        const route = this.host.route;
        if (this.sourceList.view !== route) this.sourceList.view = route;
        this.mountView(route);
    }

    private mountView(route: View): void {
        const tag = VIEW_TAGS[route.kind];
        this.ensureView(route, tag);
        const view = this.view;
        if (!view) return;
        if (tag === 'article-list') this.updateArticleList(view, route);
        else if (tag === 'settings-view') this.updateSettingsView(view, route);
        else if (tag === 'shared-view') this.updateSharedView(view, route);
    }

    /** Reuse the mounted view unless the route needs a different element. */
    private ensureView(route: View, tag: string): void {
        const boardKey =
            route.kind === 'board'
                ? route.id
                : route.kind === 'shared-board'
                  ? route.token
                  : route.kind === 'storyline'
                    ? route.id
                    : route.kind === 'dossier'
                      ? route.key
                      : '';
        const key = boardKey ? tag + '|' + boardKey : tag;
        if (this.view && this.viewKey === key) return;
        const next = document.createElement(tag);
        next.addEventListener('open-article', this.host.onOpenArticle);
        next.addEventListener('open-cluster-member', this.host.onOpenClusterMember);
        if (tag === 'board-view') attachBoardId(next, route);
        if (tag === 'shared-board-view') attachSharedToken(next, route);
        if (tag === 'storyline-view') attachClusterId(next, route);
        if (tag === 'dossier-view') attachEntityKey(next, route);
        if (this.view) this.main.replaceChild(next, this.view);
        else this.main.insertBefore(next, this.overlay);
        this.view = next;
        this.viewKey = key;
    }

    private updateArticleList(view: HTMLElement, route: View): void {
        const list = view as ArticleListElement;
        if (list.view !== route) list.view = route;
        const active = !this.host.article;
        if (list.active !== active) list.active = active;
        const resume = this.host.resume;
        const resumeArticleId = resume && JSON.stringify(route) === resume.view ? resume.id : null;
        if (list.resumeArticleId !== resumeArticleId) list.resumeArticleId = resumeArticleId;
        const deepLinkArticleId = this.host.article ? null : this.host.deepLinkArticleId;
        if (list.deepLinkArticleId !== deepLinkArticleId) list.deepLinkArticleId = deepLinkArticleId;
    }

    private updateSettingsView(view: HTMLElement, route: View): void {
        if (route.kind !== 'settings') return;
        const settings = view as SettingsViewElement;
        if (settings.section !== route.section) settings.section = route.section;
    }

    private updateSharedView(view: HTMLElement, route: View): void {
        if (route.kind !== 'shared') return;
        const shared = view as SharedViewElement;
        const next: SharedLink | null = route.url
            ? {
                  url: route.url,
                  ...(route.title ? { title: route.title } : {}),
                  ...(route.text ? { text: route.text } : {}),
              }
            : null;
        if (JSON.stringify(shared.link) !== JSON.stringify(next)) shared.link = next;
    }

    private renderOverlay(): void {
        const article = this.host.article;
        if (!article) {
            this.removeOverlay();
            return;
        }
        if (!this.overlay) this.createOverlay();
        const panel = this.panel;
        const handle = this.handle;
        const articleView = this.articleView;
        if (!panel || !handle || !articleView) return;
        const width = `${Math.round(this.host.articleWidth)}px`;
        if (panel.style.getPropertyValue('--article-width') !== width)
            panel.style.setProperty('--article-width', width);
        if (handle.getAttribute('aria-valuenow') !== String(Math.round(this.host.articleWidth))) {
            handle.setAttribute('aria-valuenow', String(Math.round(this.host.articleWidth)));
        }
        articleView.relatedLibrary = this.host.readContext?.items ?? [];
        if (articleView.article !== article) articleView.article = article;
    }

    private removeOverlay(): void {
        if (!this.overlay) return;
        this.overlay.remove();
        this.overlay = null;
        this.panel = null;
        this.handle = null;
        this.articleView = null;
    }

    private createOverlay(): void {
        const overlay = element('div', 'article-overlay');
        // pointer-only: the backdrop is a click-outside affordance, not the way
        // out. article-view has a visible Back button and Escape closes it, so
        // a keyboard user is not trapped here.
        const backdrop = element('div', 'article-backdrop');
        backdrop.addEventListener('click', () => this.host.closeArticle());
        overlay.append(backdrop, this.createPanel());
        this.main.appendChild(overlay);
        this.overlay = overlay;
    }

    private createPanel(): HTMLElement {
        const host = this.host;
        const panel = element('div', 'article-panel');
        panel.style.setProperty('--article-width', `${Math.round(host.articleWidth)}px`);
        const handle = this.createResizeHandle();
        const articleView = document.createElement('article-view') as ArticleViewElement;
        articleView.addEventListener('close', () => host.closeArticle());
        articleView.addEventListener('open-article', host.onOpenArticle);
        articleView.addEventListener('open-cluster-member', host.onOpenClusterMember);
        articleView.article = host.article;
        panel.append(handle, articleView);
        this.panel = panel;
        this.handle = handle;
        this.articleView = articleView;
        return panel;
    }

    private createResizeHandle(): HTMLElement {
        const host = this.host;
        const handle = element('div', 'article-panel-handle');
        handle.setAttribute('role', 'separator');
        handle.setAttribute('aria-orientation', 'vertical');
        handle.setAttribute('aria-label', 'Resize article panel');
        handle.setAttribute('aria-valuenow', String(Math.round(host.articleWidth)));
        handle.setAttribute('aria-valuemin', String(MIN_ARTICLE_PANEL_WIDTH));
        handle.setAttribute('aria-valuemax', String(MAX_ARTICLE_PANEL_WIDTH));
        handle.setAttribute('tabindex', '0');
        handle.title = 'Drag to resize';
        handle.addEventListener('pointerdown', host.onArticleResizeStart);
        handle.addEventListener('pointermove', host.onArticleResizeMove);
        handle.addEventListener('pointerup', host.onArticleResizeEnd);
        handle.addEventListener('pointercancel', host.onArticleResizeEnd);
        handle.addEventListener('keydown', host.onArticleResizeKey);
        const grip = element('span', 'article-panel-grip');
        grip.setAttribute('aria-hidden', 'true');
        handle.appendChild(grip);
        return handle;
    }

    private renderToasts(): void {
        const notices = this.host.toasts;
        const key = notices.map((notice) => `${notice.id}\u0000${notice.kind}\u0000${notice.message}`).join('\u0001');
        if (key === this.toastKey) return;
        this.toastKey = key;
        const buttons = notices.map((notice) => {
            const node = element('button', notice.kind === 'info' ? 'toast toast-info' : 'toast');
            node.textContent = notice.message;
            node.addEventListener('click', () => dismissToast(notice.id));
            return node;
        });
        this.dialogs.toasts.replaceChildren(...buttons);
    }

    private renderDialogs(): void {
        const host = this.host;
        const { shortcuts, palette } = this.dialogs;
        if (shortcuts.open !== host.shortcutsOpen) shortcuts.open = host.shortcutsOpen;
        if (palette.open !== host.paletteOpen) palette.open = host.paletteOpen;
        if (palette.commands !== host.paletteCommands) palette.commands = host.paletteCommands;
    }
}
