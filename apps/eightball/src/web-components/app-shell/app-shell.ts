import {
    setCommunitySort,
    setCommunityType,
    setFeedType,
    setNsfwFilter,
    setPostSort,
    setViewMode,
} from '../../mutations';
import { authQuery, QueryController, settingsQuery, siteQuery } from '../../query/query';
import { getHistory, navigate, parseView } from '../../router';
import type {
    AuthSession,
    FeedType,
    NsfwFilter,
    PostFeedType,
    PostSort,
    Settings,
    SiteResult,
    Software,
    View,
    ViewMode,
} from '../../types';
import { communitySortsFor, postSortsFor } from '../../types';
import { append, element as make, VanillaElement } from '../vanilla-element';
import '../account-button/account-button';
import '../community-list/community-list';
import '../community-view/community-view';
import '../post-list/post-list';
import '../scroll-feed/scroll-feed';
import '../settings-view/settings-view';
import '../wire-view/wire-view';
import 'gateway-umbrella';
import styles from './app-shell.css?inline';

type Props = Record<string, unknown>;

export class AppShell extends VanillaElement {
    static override styles = { cssText: styles };

    private view: View = { kind: 'feed' };

    private readonly settingsController = new QueryController<Settings>(this, () => settingsQuery());
    private readonly siteController = new QueryController<SiteResult>(this, () => {
        const instance = this.settingsController.value.data?.instance;
        return instance ? siteQuery(instance) : { ...siteQuery(''), enabled: false };
    });
    private readonly authController = new QueryController<AuthSession | null>(this, () =>
        authQuery(this.settingsController.value.data?.instance ?? ''),
    );
    private unlisten: (() => void) | null = null;

    private rendered = false;
    private controls!: HTMLDivElement;
    private viewHost!: HTMLElement;
    private account!: HTMLElement & Props;
    private readonly viewChildren = new Map<string, HTMLElement & Props>();

    override connectedCallback(): void {
        super.connectedCallback();
        this.view = parseView(getHistory().location.pathname);
        this.unlisten = getHistory().subscribe(({ location }) => {
            this.view = parseView(location.pathname);
            this.requestUpdate('view', null);
        });
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.unlisten?.();
        this.unlisten = null;
    }

    private get settings(): Settings | undefined {
        return this.settingsController.value.data;
    }
    private get instance(): string {
        return this.settings?.instance ?? '';
    }
    private get software(): Software {
        return this.siteController.value.data?.software ?? 'lemmy';
    }
    private get authJwt(): string {
        return this.authController.value.data?.jwt ?? '';
    }
    private get loggedIn(): boolean {
        return !!this.authController.value.data;
    }

    private select(
        title: string,
        label: string,
        value: string,
        options: readonly string[],
        onchange: (e: Event) => void,
    ): HTMLSelectElement {
        const select = make('select', 'sort-select');
        select.title = title;
        select.setAttribute('aria-label', label);
        select.addEventListener('change', onchange);
        for (const option of options) {
            const el = make('option', null, option);
            el.value = option;
            el.selected = option === value;
            select.appendChild(el);
        }
        return select;
    }

    private readonly onFeedTypeChange = (event: Event): void => {
        setFeedType((event.target as HTMLSelectElement).value as PostFeedType);
    };
    private readonly onPostSortChange = (event: Event): void => {
        setPostSort((event.target as HTMLSelectElement).value as PostSort);
    };
    private readonly onCommunitySortChange = (event: Event): void => {
        setCommunitySort((event.target as HTMLSelectElement).value as PostSort);
    };
    private readonly onNsfwFilterChange = (event: Event): void => {
        setNsfwFilter((event.target as HTMLSelectElement).value as NsfwFilter);
    };
    private readonly onCommunityTypeChange = (event: Event): void => {
        setCommunityType((event.target as HTMLSelectElement).value as FeedType);
    };
    private readonly onViewModeChange = (event: Event): void => {
        setViewMode((event.target as HTMLSelectElement).value as ViewMode);
    };

    private postFeedTypes(): PostFeedType[] {
        const types: PostFeedType[] = ['All', 'Local'];
        if (this.loggedIn) {
            types.push('Subscribed');
            if (this.software === 'lemmy') types.push('Suggested');
        }
        return types;
    }

    private communityFeedTypes(): FeedType[] {
        const types: FeedType[] = ['All', 'Local'];
        if (this.loggedIn) {
            types.push('Subscribed');
            if (this.software === 'lemmy') types.push('ModeratorView');
        }
        return types;
    }

    private clampFeedType(type: PostFeedType): PostFeedType {
        return this.postFeedTypes().includes(type) ? type : 'All';
    }
    private clampCommunityType(type: FeedType): FeedType {
        return this.communityFeedTypes().includes(type) ? type : 'All';
    }
    private clampSort(sort: PostSort, sorts: readonly PostSort[]): PostSort {
        return sorts.includes(sort) ? sort : 'Hot';
    }

    private syncControls(): void {
        this.controls.replaceChildren();
        const settings = this.settings;
        if (!settings || this.view.kind === 'settings' || this.view.kind === 'sloup') return;
        append(
            this.controls,
            this.select('Feed view', 'Feed view', settings.viewMode, ['list', 'scroll'], this.onViewModeChange),
            this.select(
                'NSFW content filter',
                'NSFW content filter',
                settings.nsfwFilter,
                ['Include', 'Exclude', 'Only'],
                this.onNsfwFilterChange,
            ),
        );
        if (this.view.kind === 'feed') {
            append(
                this.controls,
                this.select(
                    'Feed listing',
                    'Feed listing',
                    this.clampFeedType(settings.feedType),
                    this.postFeedTypes(),
                    this.onFeedTypeChange,
                ),
                this.select('Sort', 'Sort', settings.postSort, postSortsFor(this.software), this.onPostSortChange),
            );
        } else if (this.view.kind === 'community') {
            append(
                this.controls,
                this.select('Sort', 'Sort', settings.postSort, postSortsFor(this.software), this.onPostSortChange),
            );
        } else {
            append(
                this.controls,
                this.select(
                    'Community listing',
                    'Community listing',
                    this.clampCommunityType(settings.communityType),
                    this.communityFeedTypes(),
                    this.onCommunityTypeChange,
                ),
                this.select(
                    'Sort',
                    'Sort',
                    settings.communitySort,
                    communitySortsFor(this.software),
                    this.onCommunitySortChange,
                ),
            );
        }
    }

    private child(tag: string, key: string): HTMLElement & Props {
        let element = this.viewChildren.get(key);
        if (!element) {
            element = document.createElement(tag) as HTMLElement & Props;
            this.viewChildren.set(key, element);
        }
        return element;
    }

    private patch(element: HTMLElement & Props, values: Record<string, unknown>): void {
        for (const [key, value] of Object.entries(values)) {
            if (element[key] !== value) element[key] = value;
        }
    }

    private syncView(): void {
        const settings = this.settings;
        let child: HTMLElement | null = null;
        if (!settings) {
            child = make('div', 'boot-skeleton');
        } else if (this.view.kind === 'settings') {
            const view = this.child('eb-settings-view', 'settings');
            this.patch(view, {
                settings,
                site: this.siteController.value.data?.site ?? null,
                software: this.software,
            });
            child = view;
        } else {
            const site = this.siteController.value;
            if (site.status === 'error') {
                child = this.bootError();
            } else if (!site.data) {
                child = make('div', 'boot-skeleton');
            } else {
                const postSort = this.clampSort(settings.postSort, postSortsFor(this.software));
                const common = {
                    instance: this.instance,
                    sort: postSort,
                    software: this.software,
                    nsfwFilter: settings.nsfwFilter,
                    auth: this.authJwt,
                };
                if (this.view.kind === 'feed') {
                    const tag = settings.viewMode === 'scroll' ? 'eb-scroll-feed' : 'eb-post-list';
                    const view = this.child(tag, `feed:${tag}`);
                    this.patch(view, { ...common, feedType: this.clampFeedType(settings.feedType) });
                    child = view;
                } else if (this.view.kind === 'sloup') {
                    const view = this.child('eb-wire-view', 'sloup');
                    this.patch(view, {
                        ...common,
                        feedType: this.clampFeedType(settings.feedType),
                        wireWeights: settings.wireWeights ?? null,
                    });
                    child = view;
                } else if (this.view.kind === 'communities') {
                    const view = this.child('eb-community-list', 'communities');
                    this.patch(view, {
                        ...common,
                        type: this.clampCommunityType(settings.communityType),
                        sort: this.clampSort(settings.communitySort, communitySortsFor(this.software)),
                    });
                    child = view;
                } else {
                    const view = this.child('eb-community-view', `community:${this.view.communityId}`);
                    this.patch(view, {
                        ...common,
                        communityId: this.view.communityId,
                        viewMode: settings.viewMode,
                    });
                    child = view;
                }
            }
        }
        if (this.viewHost.firstElementChild !== child) this.viewHost.replaceChildren(child);
    }

    private bootError(): HTMLElement {
        const box = make('div', 'boot-error');
        const detail =
            this.siteController.value.error instanceof Error
                ? this.siteController.value.error.message
                : String(this.siteController.value.error ?? '');
        const actions = make('div', 'state-actions');
        const retry = make('button', 'retry-button', 'Retry');
        retry.addEventListener('click', () => this.siteController.refetch());
        const settings = make('button', 'retry-button', 'Change instance');
        settings.addEventListener('click', () => navigate({ kind: 'settings' }));
        append(actions, retry, settings);
        append(
            box,
            make('p', 'state-title', `Could not reach ${this.instance}`),
            make('p', 'state-detail', detail),
            actions,
        );
        return box;
    }

    private nav(title: string, kind: View['kind']): HTMLButtonElement {
        const button = make('button', this.view.kind === kind ? 'nav-link active' : 'nav-link', title);
        button.addEventListener('click', () => {
            // Re-tapping Sloup/Home while on Sloup deals a fresh hand.
            if (kind === 'sloup' && this.view.kind === 'sloup') {
                const wire = this.viewChildren.get('sloup') as unknown as { refresh?: () => void } | undefined;
                wire?.refresh?.();
                return;
            }
            navigate({ kind } as View);
        });
        return button;
    }

    override render(): void {
        if (!this.rendered) {
            const header = make('header', 'topbar');
            const nav = make('nav', 'nav');
            this.brandLink = make('a', 'brand', 'Lemmy Scroll');
            this.brandLink.href = './';
            append(nav, this.brandLink);
            const right = make('div', 'topbar-right');
            this.controls = make('div', 'controls');
            this.account = document.createElement('eb-account-button') as unknown as HTMLElement & Props;
            const appsButton = document.createElement('wb-apps-button');
            appsButton.setAttribute('current-app', 'eightball');
            append(right, this.controls, appsButton, this.account);
            append(header, nav, right);

            const view = make('main', 'view');
            append(view, make('h1', 'visually-hidden', 'Lemmy Scroll'));
            this.viewHost = make('div', 'view-host');
            view.appendChild(this.viewHost);

            append(this.renderRoot, header, view);
            // Nav buttons are rebuilt below; keep the container reference.
            this.navBar = nav;
            this.rendered = true;
        }
        this.navBar.replaceChildren(
            this.brandLink,
            this.nav('Feed', 'feed'),
            this.nav('Sloup', 'sloup'),
            this.nav('Communities', 'communities'),
            this.nav('Settings', 'settings'),
        );
        this.syncControls();
        this.patch(this.account, { instance: this.instance, software: this.software });
        this.syncView();
    }

    private navBar!: HTMLElement;
    private brandLink!: HTMLAnchorElement;
}

customElements.define('eb-app-shell', AppShell);

declare global {
    interface HTMLElementTagNameMap {
        'eb-app-shell': AppShell;
    }
}
