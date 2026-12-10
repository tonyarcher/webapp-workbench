import { getTheme, type Theme } from '../../packages/core/theme';
import { loadReaderMode, selectReaderMode, type ReaderMode } from '../../services/reading/reader-mode';
import {
    cancelDiscoverPanel,
    discoverSite as discoverSiteHost,
    openDiscoverPanel,
    subscribeToFeed as subscribeToFeedHost,
} from './settings-general-discovery';
import {
    resolveActivityPub as resolveActivityPubHost,
    followActivityPub as followActivityPubHost,
} from './settings-general-activitypub';
import {
    resolveAtprotocol as resolveAtprotocolHost,
    followAtprotocol as followAtprotocolHost,
    resolveYoutube as resolveYoutubeHost,
    followYoutube as followYoutubeHost,
    resolveReddit as resolveRedditHost,
    followReddit as followRedditHost,
} from './settings-general-activitypub';
import {
    approveNewsletterSender as approveNewsletterSenderHost,
    blockNewsletterSender as blockNewsletterSenderHost,
    disableNewsletter as disableNewsletterHost,
    loadNewsletter as loadNewsletterHost,
    regenerateNewsletter as regenerateNewsletterHost,
} from './settings-general-newsletter';
import { loadMastodonHost, loadShareTargets } from '../../services/export/share-settings';
import { loadUsageEnabled, recordUsage } from '../../services/storage/usage';
import {
    notificationState as readNotificationState,
    type NotificationState,
} from '../../services/alerts/notifications';
import { SETTINGS_SECTIONS } from './settings-general-sections';
import {
    askForNotificationsImpl,
    disableWebPushNowImpl,
    enableWebPushNowImpl,
    refreshNotificationStateImpl,
    refreshWebPushStateImpl,
    runInstallApp as runInstallAppHost,
    sendTestNotificationImpl,
    setBadgeEnabledImpl,
    setBriefingScheduleImpl,
    setNotificationsEnabledImpl,
    setQuietHoursImpl,
    setUsageEnabledImpl,
} from './settings-general-notifications';
import { loadQuietHours, type QuietHours } from '../../services/alerts/quiet-hours';
import { loadBriefingSchedule, type BriefingSchedule } from '../../services/brief/briefing-schedule';
import { badgeEnabled } from '../../services/alerts/app-badge';
import { loadNotificationsEnabled } from '../../services/alerts/notifications';
import type {
    ActorResolveResult,
    AtprotocolResolveResult,
    DiscoveredFeed,
    RedditResolveResult,
    NewsletterAddressResult,
    NewsletterSenderResult,
    YoutubeResolveResult,
    ScrapeCandidate,
    ScrapePreview,
} from '../../services/api';
import type { ShareTarget } from '../../services/export/share';
import {
    cancelScrapePanel,
    chooseStrategy,
    followPage,
    openScrapePanel,
    previewPage,
    toggleCandidate,
    toggleScrapeBrowserPanel,
} from './settings-general-scrape';
import {
    cancelAdd,
    exportFile,
    type ExportFormat,
    importFile,
    migrateLibraryData,
    openAdd,
    openImport,
    openMuteFilters,
    submitAdd,
    clearMastodonDraft,
    submitMastodon,
    toggleShare,
} from './settings-general-feeds';
import {
    disableWeeklyPicks as disableWeeklyPicksHost,
    enableWeeklyPicks as enableWeeklyPicksHost,
    freshWeeklyPicksState,
    loadWeeklyPicks as loadWeeklyPicksHost,
    regenerateWeeklyPicks as regenerateWeeklyPicksHost,
    type WeeklyPicksUiState,
} from './sections/settings-section-weekly-picks';
import {
    freshAdminStorageState,
    ensureAdminProbed,
    loadAdminStorage as loadAdminStorageHost,
    type AdminStorageUiState,
} from './sections/settings-section-admin-storage';
import {
    freshSourcePolicyState,
    loadSourcePolicy as loadSourcePolicyHost,
    saveSourcePolicy as saveSourcePolicyHost,
    type SourcePolicyUiState,
} from './sections/settings-section-source-policy';
import { applyThemeClick, el } from './settings-general-dom';
import styles from './settings-general.css?inline';

/** Install a reactive accessor. Assignments request the same batched paint Lit used to. */
function defineReactive<T>(host: SettingsGeneral, name: string, initial: T): void {
    let current = initial;
    Object.defineProperty(host, name, {
        configurable: true,
        enumerable: true,
        get(): T {
            return current;
        },
        set(next: T): void {
            if (Object.is(current, next)) return;
            current = next;
            host.requestUpdate();
        },
    });
}

/**
 * The General tab of the settings area: appearance, reader typography, sharing,
 * feed import/export, and about. Built once, its five sections are rebuilt from
 * plain DOM in `paint()`. It used to be a modal dialog; it is a page panel now,
 * so there is no open state, backdrop, or focus trap.
 */
export class SettingsGeneral extends HTMLElement {
    declare theme: Theme;
    declare readerMode: ReaderMode;
    declare adding: boolean;
    declare busy: boolean;
    declare exportFormat: ExportFormat;
    declare migrating: boolean;
    declare status: string;
    declare statusError: boolean;
    declare importReportText: string;
    declare wk: WeeklyPicksUiState;
    declare sp: SourcePolicyUiState;
    declare admin: AdminStorageUiState;
    declare mastodonHost: string;
    declare shareStatus: string;
    declare shareStatusError: boolean;
    declare shareTargets: ShareTarget[];
    declare showHistory: boolean;
    declare usageEnabled: boolean;
    declare scrapeOpen: boolean;
    declare scrapeBusy: boolean;
    declare scrapeStatus: string;
    declare scrapeStatusError: boolean;
    declare scrapeCandidates: ScrapeCandidate[];
    declare scrapeSelected: string[];
    declare scrapePreview: ScrapePreview | null;
    declare scrapeStrategyId: string;
    declare scrapeBrowser: boolean;
    declare discoverOpen: boolean;
    declare discoverBusy: boolean;
    declare discoverStatus: string;
    declare discoverStatusError: boolean;
    declare discovered: DiscoveredFeed[];
    declare apBusy: boolean;
    declare apStatus: string;
    declare apStatusError: boolean;
    declare apActor: ActorResolveResult | null;
    declare atpBusy: boolean;
    declare atpStatus: string;
    declare atpStatusError: boolean;
    declare atpActor: AtprotocolResolveResult | null;
    declare ytBusy: boolean;
    declare ytStatus: string;
    declare ytStatusError: boolean;
    declare ytSource: YoutubeResolveResult | null;
    declare rdBusy: boolean;
    declare rdStatus: string;
    declare rdStatusError: boolean;
    declare rdSource: RedditResolveResult | null;
    declare nlBusy: boolean;
    declare nlStatus: string;
    declare nlStatusError: boolean;
    declare nlAddress: NewsletterAddressResult | null;
    declare nlSenders: NewsletterSenderResult[];
    declare notificationState: NotificationState;
    declare notificationStatus: string;
    declare notificationStatusError: boolean;
    declare quietHours: QuietHours;
    declare briefingSchedule: BriefingSchedule;
    declare webPushSubscribed: boolean;
    declare badgeEnabled: boolean;
    declare notificationsEnabled: boolean;

    private bodyEl: HTMLDivElement | null = null;
    private updateScheduled = false;
    private updateResolvers: Array<(value: boolean) => void> = [];
    /** Text typed into a field before a paint; restored only while focused. */
    mastodonDraft: string | null = null;
    private addUrlDraft: string | null = null;
    private scrapeUrlDraft: string | null = null;
    private scrapeSelectorDraft: string | null = null;
    /** Latest-wins guard: a slow mount refresh must not overwrite an action. */
    private webPushOpRef = { current: 0 };

    constructor() {
        super();
        defineReactive(this, 'theme', 'light' as Theme);
        defineReactive(this, 'readerMode', loadReaderMode());
        defineReactive(this, 'adding', false);
        defineReactive(this, 'busy', false);
        defineReactive(this, 'exportFormat', 'opml' as ExportFormat);
        defineReactive(this, 'migrating', false);
        defineReactive(this, 'status', '');
        defineReactive(this, 'importReportText', '');
        defineReactive(this, 'wk', freshWeeklyPicksState());
        defineReactive(this, 'sp', freshSourcePolicyState());
        defineReactive(this, 'admin', freshAdminStorageState());
        defineReactive(this, 'statusError', false);
        defineReactive(this, 'mastodonHost', '');
        defineReactive(this, 'shareStatus', '');
        defineReactive(this, 'shareStatusError', false);
        defineReactive(this, 'shareTargets', [] as ShareTarget[]);
        defineReactive(this, 'showHistory', false);
        defineReactive(this, 'usageEnabled', false);
        defineReactive(this, 'scrapeOpen', false);
        defineReactive(this, 'scrapeBusy', false);
        defineReactive(this, 'scrapeStatus', '');
        defineReactive(this, 'scrapeStatusError', false);
        defineReactive(this, 'scrapeCandidates', [] as ScrapeCandidate[]);
        defineReactive(this, 'scrapeSelected', [] as string[]);
        defineReactive(this, 'scrapePreview', null as ScrapePreview | null);
        defineReactive(this, 'scrapeStrategyId', '');
        defineReactive(this, 'scrapeBrowser', false);
        defineReactive(this, 'discoverOpen', false);
        defineReactive(this, 'discoverBusy', false);
        defineReactive(this, 'discoverStatus', '');
        defineReactive(this, 'discoverStatusError', false);
        defineReactive(this, 'discovered', [] as DiscoveredFeed[]);
        defineReactive(this, 'apBusy', false);
        defineReactive(this, 'apStatus', '');
        defineReactive(this, 'apStatusError', false);
        defineReactive(this, 'apActor', null as ActorResolveResult | null);
        defineReactive(this, 'atpBusy', false);
        defineReactive(this, 'atpStatus', '');
        defineReactive(this, 'atpStatusError', false);
        defineReactive(this, 'atpActor', null as AtprotocolResolveResult | null);
        defineReactive(this, 'ytBusy', false);
        defineReactive(this, 'ytStatus', '');
        defineReactive(this, 'ytStatusError', false);
        defineReactive(this, 'ytSource', null as YoutubeResolveResult | null);
        defineReactive(this, 'rdBusy', false);
        defineReactive(this, 'rdStatus', '');
        defineReactive(this, 'rdStatusError', false);
        defineReactive(this, 'rdSource', null as RedditResolveResult | null);
        defineReactive(this, 'nlBusy', false);
        defineReactive(this, 'nlStatus', '');
        defineReactive(this, 'nlStatusError', false);
        defineReactive(this, 'nlAddress', null as NewsletterAddressResult | null);
        defineReactive(this, 'nlSenders', [] as NewsletterSenderResult[]);
        defineReactive(this, 'notificationState', 'unsupported' as NotificationState);
        defineReactive(this, 'notificationStatus', '');
        defineReactive(this, 'notificationStatusError', false);
        defineReactive(this, 'quietHours', loadQuietHours());
        defineReactive(this, 'briefingSchedule', loadBriefingSchedule());
        defineReactive(this, 'webPushSubscribed', false);
        defineReactive(this, 'badgeEnabled', badgeEnabled());
        defineReactive(this, 'notificationsEnabled', loadNotificationsEnabled());
        this.resetState();
    }

    get updateComplete(): Promise<boolean> {
        return new Promise((resolve) => {
            this.updateResolvers.push(resolve);
            setTimeout(() => {
                const index = this.updateResolvers.indexOf(resolve);
                if (index < 0) return;
                this.updateResolvers.splice(index, 1);
                resolve(true);
            }, 0);
        });
    }

    requestUpdate(): void {
        if (this.updateScheduled) return;
        this.updateScheduled = true;
        queueMicrotask(() => {
            this.updateScheduled = false;
            try {
                this.paint();
            } finally {
                this.resolveUpdate();
            }
        });
    }

    private resolveUpdate(): void {
        for (const resolve of this.updateResolvers.splice(0)) resolve(true);
    }

    private refreshWebPushState(): void {
        refreshWebPushStateImpl(this, this.webPushOpRef);
    }

    connectedCallback(): void {
        if (!this.bodyEl) this.build();
        // The reader may have changed the site permission in browser settings
        // while another panel was open, so read it again on every mount.
        this.notificationState = readNotificationState();
        this.refreshWebPushState();
        this.paint();
        recordUsage('settings_panel_viewed');
    }

    private build(): void {
        const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
        const style = el('style');
        style.textContent = styles;
        const panel = el('div', 'panel');
        panel.append(el('h2', undefined, 'General'));
        const body = el('div', 'body');
        body.tabIndex = 0;
        panel.append(body);
        shadow.append(style, panel);
        this.bodyEl = body;
    }

    private paint(): void {
        if (!this.bodyEl) return;
        const focusKey = this.focusedKey();
        this.captureDrafts();
        ensureAdminProbed(this);
        this.bodyEl.replaceChildren(
            ...SETTINGS_SECTIONS.filter((section) => section.isVisible(this)).map((section) => section.build(this)),
        );
        this.restoreDrafts();
        this.restoreFocus(focusKey);
    }

    private focusedKey(): string | null {
        return this.shadowRoot?.activeElement?.getAttribute('data-focus-key') ?? null;
    }

    /**
     * A repaint replaces the body, so focus would fall back to `<body>`. Put it
     * back on the control the reader was using, found by its stable key.
     */
    private restoreFocus(key: string | null): void {
        if (!key || !this.bodyEl) return;
        for (const node of this.bodyEl.querySelectorAll<HTMLElement>('[data-focus-key]')) {
            if (node.getAttribute('data-focus-key') !== key) continue;
            node.focus();
            return;
        }
    }

    /** Keep typed text while its field is focused; a loaded value always wins. */
    private captureDrafts(): void {
        this.mastodonDraft = null;
        this.addUrlDraft = null;
        const scrapeUrlField = this.shadowRoot?.querySelector<HTMLInputElement>('input[data-scrape-url]');
        if (scrapeUrlField) this.scrapeUrlDraft = scrapeUrlField.value;
        const scrapeSelectorField = this.shadowRoot?.querySelector<HTMLInputElement>('input[data-scrape-selector]');
        if (scrapeSelectorField) this.scrapeSelectorDraft = scrapeSelectorField.value;
        const active = this.shadowRoot?.activeElement;
        if (!(active instanceof HTMLInputElement)) return;
        if (active.id === 'mastodon-host') this.mastodonDraft = active.value;
        if (active.hasAttribute('data-add-url')) this.addUrlDraft = active.value;
    }

    private restoreDrafts(): void {
        const mastodon = this.shadowRoot?.querySelector<HTMLInputElement>('#mastodon-host');
        if (mastodon && this.mastodonDraft !== null) mastodon.value = this.mastodonDraft;
        const addUrl = this.shadowRoot?.querySelector<HTMLInputElement>('input[data-add-url]');
        if (addUrl && this.addUrlDraft !== null) addUrl.value = this.addUrlDraft;
        const scrapeUrl = this.shadowRoot?.querySelector<HTMLInputElement>('input[data-scrape-url]');
        if (scrapeUrl && this.scrapeUrlDraft !== null) scrapeUrl.value = this.scrapeUrlDraft;
        const scrapeSelector = this.shadowRoot?.querySelector<HTMLInputElement>('input[data-scrape-selector]');
        if (scrapeSelector && this.scrapeSelectorDraft !== null) scrapeSelector.value = this.scrapeSelectorDraft;
    }

    /** Load the persisted values. The panel is a page, so this runs once per mount. */
    private resetState(): void {
        this.theme = getTheme();
        this.mastodonHost = loadMastodonHost();
        this.shareTargets = loadShareTargets();
        this.shareStatus = '';
        this.shareStatusError = false;
        this.showHistory = false;
        this.usageEnabled = loadUsageEnabled();
        this.mastodonDraft = null;
        this.addUrlDraft = null;
        this.scrapeOpen = false;
        this.scrapeStatus = '';
        this.scrapeCandidates = [];
        this.scrapeSelected = [];
        this.scrapeUrlDraft = null;
        this.scrapeSelectorDraft = null;
        this.discoverOpen = false;
        this.discoverStatus = '';
        this.discovered = [];
        this.notificationState = readNotificationState();
        this.notificationStatus = '';
        this.notificationStatusError = false;
        this.quietHours = loadQuietHours();
        this.briefingSchedule = loadBriefingSchedule();
        this.badgeEnabled = badgeEnabled();
        this.notificationsEnabled = loadNotificationsEnabled();
    }

    setReaderMode = (mode: ReaderMode): void => selectReaderMode(this, mode);

    toggleShareTarget = (target: ShareTarget, checked: boolean): void => toggleShare(this, target, checked);

    submitMastodonHost = (): void => void submitMastodon(this);

    clearMastodonDraft = (): void => clearMastodonDraft(this);

    toggleHistory = (): void => {
        this.showHistory = !this.showHistory;
    };

    setUsageEnabled = (enabled: boolean): void => setUsageEnabledImpl(this, enabled);

    requestNotifications = (): void => void this.askForNotifications();

    /**
     * The permission prompt needs the click that led here; this only runs from
     * the panel's button. State is re-read after the await, and the element may
     * have left the page while the browser prompt was open.
     */
    private async askForNotifications(): Promise<void> {
        await askForNotificationsImpl(this);
    }

    sendTest = (): void => void this.sendTestNotification();

    enableWebPush = (): void => {
        void this.enableWebPushNow();
    };

    private async enableWebPushNow(): Promise<void> {
        await enableWebPushNowImpl(this, this.webPushOpRef);
    }

    disableWebPush = (): void => {
        void this.disableWebPushNow();
    };

    private async disableWebPushNow(): Promise<void> {
        await disableWebPushNowImpl(this, this.webPushOpRef);
    }

    private async sendTestNotification(): Promise<void> {
        await sendTestNotificationImpl(this);
    }

    /** Browsers cannot re-prompt after a denial; re-read the state instead. */
    refreshNotificationState = (): void => refreshNotificationStateImpl(this);

    /** The shared preference F1 alerts and K4 briefings read before notifying. */
    setQuietHours = (next: QuietHours): void => setQuietHoursImpl(this, next);

    /** K4 scheduled briefings: opt-in morning/evening slots in the reader's zone. */
    setBriefingSchedule = (next: BriefingSchedule): void => setBriefingScheduleImpl(this, next);

    setBadgeEnabled = (enabled: boolean): void => setBadgeEnabledImpl(this, enabled);

    setNotificationsEnabled = (enabled: boolean): void => setNotificationsEnabledImpl(this, enabled);

    installApp = (): void => void runInstallAppHost(this);

    openScrape = (): void => openScrapePanel(this);

    cancelScrape = (): void => {
        cancelScrapePanel(this);
        this.scrapeUrlDraft = null;
        this.scrapeSelectorDraft = null;
    };

    openDiscover = (): void => openDiscoverPanel(this);

    cancelDiscover = (): void => cancelDiscoverPanel(this);

    resolveActivityPub = (): void => void resolveActivityPubHost(this);

    followActivityPub = (): void => void followActivityPubHost(this);

    resolveAtprotocol = (): void => void resolveAtprotocolHost(this);

    followAtprotocol = (): void => void followAtprotocolHost(this);

    resolveYoutube = (): void => void resolveYoutubeHost(this);
    followYoutube = (): void => void followYoutubeHost(this);
    resolveReddit = (): void => void resolveRedditHost(this);
    followReddit = (): void => void followRedditHost(this);
    loadNewsletter = (): void => void loadNewsletterHost(this);
    regenerateNewsletter = (): void => void regenerateNewsletterHost(this);
    disableNewsletter = (): void => void disableNewsletterHost(this);
    approveNewsletterSender = (id: string): void => void approveNewsletterSenderHost(this, id);
    blockNewsletterSender = (id: string): void => void blockNewsletterSenderHost(this, id);
    loadWeeklyPicks = (): void => void loadWeeklyPicksHost(this);
    enableWeeklyPicks = (): void => void enableWeeklyPicksHost(this);
    disableWeeklyPicks = (): void => void disableWeeklyPicksHost(this);
    regenerateWeeklyPicks = (): void => void regenerateWeeklyPicksHost(this);
    loadSourcePolicy = (): void => void loadSourcePolicyHost(this);
    saveSourcePolicy = (): void => void saveSourcePolicyHost(this);
    loadAdminStorage = (): void => void loadAdminStorageHost(this);

    discoverSite = (): void => void discoverSiteHost(this);

    subscribeToFeed = (feed: DiscoveredFeed): void => void subscribeToFeedHost(this, feed);

    previewScrapePage = (): void => void previewPage(this);

    selectScrapeStrategy = (id: string): void => chooseStrategy(this, id);

    toggleScrapeCandidate = (url: string, checked: boolean): void => toggleCandidate(this, url, checked);

    toggleScrapeBrowser = (checked: boolean): void => toggleScrapeBrowserPanel(this, checked);

    followScrapePage = (): void => void followPage(this);

    onThemeClick = (event: Event): void => applyThemeClick(this, event);

    cancelAdd = (): void => cancelAdd(this);

    onImportClick = (): void => openImport(this);

    openAdd = (): void => openAdd(this);

    openMuteFilters = (): void => openMuteFilters();

    submitAdd = (): void => {
        void submitAdd(this);
    };

    onImportFile = (event: Event): void => {
        void importFile(this, event);
    };

    onExport = (): void => {
        void exportFile(this, this.exportFormat);
    };

    onExportFormat = (format: ExportFormat): void => {
        this.exportFormat = format;
    };

    onMigrate = (): void => {
        void migrateLibraryData(this);
    };
}

customElements.define('settings-general', SettingsGeneral);

declare global {
    interface HTMLElementTagNameMap {
        'settings-general': SettingsGeneral;
    }
}
