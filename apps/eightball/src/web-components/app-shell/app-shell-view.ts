import { navigate } from '../../router';
import type { NsfwFilter, ServerRecord, SiteResult } from '../../types';
import type { WireSource } from '../../services/wire/wire-proxy';
import type { StoredAuthSession } from '../../db/auth';
import { communitySortsFor, postSortsFor } from '../../types';
import { append, element as make } from '../vanilla-element';
import { clampCommunityType, clampFeedType, clampSort, type ControlsHost } from './app-shell-controls';

type Props = Record<string, unknown>;
export interface ViewHost extends ControlsHost {
    viewHost: HTMLElement;
    viewChildren: Map<string, HTMLElement & Props>;
    instance: string;
    authJwt: string;
    sessions: StoredAuthSession[];
    servers: ServerRecord[];
    wireSources: WireSource[];
    siteData: SiteResult | undefined;
    siteError: unknown;
    siteStatus: string;
    refetchSite: () => void;
}

export function child(host: ViewHost, tag: string, key: string): HTMLElement & Props {
    let element = host.viewChildren.get(key);
    if (!element) {
        element = document.createElement(tag) as HTMLElement & Props;
        host.viewChildren.set(key, element);
    }
    return element;
}

export function patch(element: HTMLElement & Props, values: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(values)) {
        if (element[key] !== value) element[key] = value;
    }
}

export function bootError(host: ViewHost): HTMLElement {
    const box = make('div', 'boot-error');
    const detail = host.siteError instanceof Error ? host.siteError.message : String(host.siteError ?? '');
    const actions = make('div', 'state-actions');
    const retry = make('button', 'retry-button', 'Retry');
    retry.addEventListener('click', () => host.refetchSite());
    const settings = make('button', 'retry-button', 'Change instance');
    settings.addEventListener('click', () => navigate({ kind: 'settings' }));
    append(actions, retry, settings);
    append(
        box,
        make('p', 'state-title', 'Could not reach ' + host.instance),
        make('p', 'state-detail', detail),
        actions,
    );
    return box;
}

export function syncView(host: ViewHost): void {
    const settings = host.settings;
    let next: HTMLElement | null = null;
    if (!settings) {
        next = make('div', 'boot-skeleton');
    } else if (host.view.kind === 'settings') {
        const view = child(host, 'eb-settings-view', 'settings');
        patch(view, { settings, site: host.siteData?.site ?? null, software: host.software });
        next = view;
    } else if (host.siteStatus === 'error') {
        next = bootError(host);
    } else if (!host.siteData) {
        next = make('div', 'boot-skeleton');
    } else {
        const postSort = clampSort(settings.postSort, postSortsFor(host.software));
        const common = {
            instance: host.instance,
            sort: postSort,
            software: host.software,
            nsfwFilter: settings.nsfwFilter as NsfwFilter,
            auth: host.authJwt,
        };
        if (host.view.kind === 'feed') {
            const tag = settings.viewMode === 'scroll' ? 'eb-scroll-feed' : 'eb-post-list';
            const view = child(host, tag, 'feed:' + tag);
            patch(view, { ...common, feedType: clampFeedType(host, settings.feedType) });
            next = view;
        } else if (host.view.kind === 'sloup') {
            const view = child(host, 'eb-wire-view', 'sloup');
            patch(view, {
                ...common,
                feedType: clampFeedType(host, settings.feedType),
                wireWeights: settings.wireWeights ?? null,
                sources: host.wireSources,
            });
            next = view;
        } else if (host.view.kind === 'communities') {
            const view = child(host, 'eb-community-list', 'communities');
            patch(view, {
                ...common,
                type: clampCommunityType(host, settings.communityType),
                sort: clampSort(settings.communitySort, communitySortsFor(host.software)),
            });
            next = view;
        } else {
            const view = child(host, 'eb-community-view', 'community:' + host.view.communityId);
            patch(view, { ...common, communityId: host.view.communityId, viewMode: settings.viewMode });
            next = view;
        }
    }
    if (host.viewHost.firstElementChild !== next) host.viewHost.replaceChildren(next);
}
