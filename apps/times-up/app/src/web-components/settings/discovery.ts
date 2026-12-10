import {
    type ActorResolveResult,
    type AtprotocolResolveResult,
    type DiscoveredFeed,
    type RedditResolveResult,
    type YoutubeResolveResult,
} from '../../services/api';
import { invalidateLibrary } from '../../packages/data/query';
import { feedsApi, sourcesApi } from '../../services/api';
import { activityPubForm, atprotocolForm, redditForm, youtubeForm } from './forms/activitypub-form';
import { newsletterForm } from './forms/newsletter';
import { FeedsPanel } from './feeds';
import {
    cancelScrapePanel,
    chooseStrategy,
    followPage,
    openScrapePanel,
    previewPage,
    toggleCandidate,
    toggleScrapeBrowserPanel,
} from './forms/scrape';
import { button, el, statusLine } from './dom';
import type { PanelHost } from './sections';

/** State and setters the discovery handlers need from the settings panel. */
export interface DiscoveryHost {
    discoverBusy: boolean;
    discoverStatus: string;
    discoverStatusError: boolean;
    discovered: DiscoveredFeed[];
    status: string;
    statusError: boolean;
    shadowRoot: ShadowRoot | null;
    cancelDiscover: () => void;
}

/** Finder state across discover/ActivityPub/AT Protocol rows, reset on open and cancel. */
export interface FinderResetHost extends DiscoveryHost {
    apActor: ActorResolveResult | null;
    apStatus: string;
    apStatusError: boolean;
    atpActor: AtprotocolResolveResult | null;
    atpStatus: string;
    atpStatusError: boolean;
    ytSource: YoutubeResolveResult | null;
    ytStatus: string;
    ytStatusError: boolean;
    rdSource: RedditResolveResult | null;
    rdStatus: string;
    rdStatusError: boolean;
}

/** Open the finder with every finder row reset. */
export function openDiscoverPanel(host: FinderResetHost & { discoverOpen: boolean }): void {
    host.discoverOpen = true;
    resetFinderState(host);
}

/** Close the finder, dropping anything found in it. */
export function cancelDiscoverPanel(host: FinderResetHost & { discoverOpen: boolean }): void {
    host.discoverOpen = false;
    resetFinderState(host);
}

export function resetFinderState(host: FinderResetHost): void {
    host.discoverStatus = '';
    host.discovered = [];
    host.apActor = null;
    host.apStatus = '';
    host.apStatusError = false;
    host.atpActor = null;
    host.atpStatus = '';
    host.atpStatusError = false;
    host.ytSource = null;
    host.ytStatus = '';
    host.ytStatusError = false;
    host.rdSource = null;
    host.rdStatus = '';
    host.rdStatusError = false;
}

function siteUrl(host: DiscoveryHost): string {
    return host.shadowRoot?.querySelector<HTMLInputElement>('input[data-discover-url]')?.value.trim() ?? '';
}

function fail(host: DiscoveryHost, message: string): void {
    host.discoverStatus = message;
    host.discoverStatusError = true;
}

/** Paste a site address, find its feeds, and show a preview of the top three. */
export async function discoverSite(host: DiscoveryHost): Promise<void> {
    const url = siteUrl(host);
    if (!url) {
        fail(host, 'Enter the site address.');
        return;
    }
    host.discoverBusy = true;
    try {
        const result = await sourcesApi.discover(url);
        host.discovered = result.feeds;
        host.discoverStatus = result.feeds.length
            ? `${result.feeds.length} feeds found on ${result.siteTitle ?? url}.`
            : 'No feeds found on this site.';
        host.discoverStatusError = false;
    } catch (err) {
        host.discovered = [];
        fail(host, err instanceof Error ? err.message : 'Could not find feeds');
    } finally {
        host.discoverBusy = false;
    }
}

/** Subscribe to one discovered feed and close the finder. */
export async function subscribeToFeed(host: DiscoveryHost, feed: DiscoveredFeed): Promise<void> {
    host.discoverBusy = true;
    try {
        if (feed.type === 'h-feed') {
            await sourcesApi.add(feed.url, 'strategy:h-feed');
        } else {
            await feedsApi.add(feed.url);
        }
        await invalidateLibrary();
        host.status = `Following ${feed.title}.`;
        host.statusError = false;
        host.cancelDiscover();
    } catch (err) {
        fail(host, err instanceof Error ? err.message : 'Could not follow that feed');
    } finally {
        host.discoverBusy = false;
    }
}

function discoveredList(host: PanelHost): HTMLElement {
    const list = el('ul', 'discovered-list');
    for (const feed of host.discovered) {
        const item = el('li', 'discovered-item');
        const info = el('div', 'discovered-info');
        info.append(el('div', 'discovered-title', feed.title));
        info.append(el('div', 'discovered-meta', `${feed.type} | ${feed.source}`));
        for (const title of feed.recentTitles) info.append(el('div', 'discovered-story', title));
        const follow = button('btn primary', 'Subscribe', () => void host.subscribeToFeed(feed));
        follow.disabled = host.discoverBusy;
        item.append(info, follow);
        list.appendChild(item);
    }
    return list;
}

export function discoverForm(host: PanelHost): HTMLElement {
    const form = el('div', 'discover-form');
    const url = el('input');
    url.type = 'url';
    url.placeholder = 'https://example.com';
    url.setAttribute('data-discover-url', '');
    url.setAttribute('aria-label', 'Site address');
    const find = button('btn', 'Find feeds', () => void host.discoverSite());
    const cancel = button('btn', 'Cancel', host.cancelDiscover);
    find.disabled = host.discoverBusy;
    form.append(url, find, cancel);
    if (host.discoverStatus) form.append(statusLine(host.discoverStatus, host.discoverStatusError));
    if (host.discovered.length) form.appendChild(discoveredList(host));
    form.appendChild(activityPubForm(host));
    form.appendChild(atprotocolForm(host));
    form.appendChild(youtubeForm(host));
    form.appendChild(redditForm(host));
    form.appendChild(newsletterForm(host));
    return form;
}

/** Scrape/discovery delegates, layered on the feeds subclass. */
export abstract class DiscoveryPanel extends FeedsPanel {
    openScrape = (): void => openScrapePanel(this);

    cancelScrape = (): void => {
        cancelScrapePanel(this);
        this.scrapeUrlDraft = null;
        this.scrapeSelectorDraft = null;
    };

    previewScrapePage = (): void => void previewPage(this);

    followScrapePage = (): void => void followPage(this);

    toggleScrapeCandidate = (url: string, checked: boolean): void => toggleCandidate(this, url, checked);

    selectScrapeStrategy = (id: string): void => chooseStrategy(this, id);

    toggleScrapeBrowser = (checked: boolean): void => toggleScrapeBrowserPanel(this, checked);

    openDiscover = (): void => openDiscoverPanel(this);

    cancelDiscover = (): void => cancelDiscoverPanel(this);

    discoverSite = (): void => void discoverSite(this);

    subscribeToFeed = (feed: DiscoveredFeed): void => void subscribeToFeed(this, feed);
}
