import { getTheme, type Theme } from '../../packages/core/theme';
import { badgeEnabled } from '../../services/alerts/app-badge';
import {
    loadNotificationsEnabled,
    type NotificationState,
    notificationState as readNotificationState,
} from '../../services/alerts/notifications';
import { loadQuietHours, type QuietHours } from '../../services/alerts/quiet-hours';
import type {
    ActorResolveResult,
    AtprotocolResolveResult,
    DiscoveredFeed,
    NewsletterAddressResult,
    NewsletterSenderResult,
    RedditResolveResult,
    ScrapeCandidate,
    ScrapePreview,
    YoutubeResolveResult,
} from '../../services/api';
import { type BriefingSchedule, loadBriefingSchedule } from '../../services/brief/briefing-schedule';
import type { ShareTarget } from '../../services/export/share';
import { loadMastodonHost, loadShareTargets } from '../../services/export/share-settings';
import { loadReaderMode, type ReaderMode } from '../../services/reading/reader-mode';
import { loadUsageEnabled, recordUsage } from '../../services/storage/usage';
import { el } from './dom';
import type { ExportFormat } from './feeds';
import {
    type AdminAuditOpsUiState,
    ensureAuditOpsProbed,
    freshAdminAuditOpsState,
} from './forms/admin/settings-section-admin-audit-ops';
import {
    type AdminFlagsOpsUiState,
    ensureFlagsOpsProbed,
    freshAdminFlagsOpsState,
} from './forms/admin/settings-section-admin-flags-ops';
import {
    type AdminInterestOpsUiState,
    ensureInterestOpsProbed,
    freshAdminInterestOpsState,
} from './forms/admin/settings-section-admin-interest-ops';
import {
    type AdminPushOpsUiState,
    ensurePushOpsProbed,
    freshAdminPushOpsState,
} from './forms/admin/settings-section-admin-push-ops';
import {
    type AdminSearchOpsUiState,
    ensureSearchOpsProbed,
    freshAdminSearchOpsState,
} from './forms/admin/settings-section-admin-search-ops';
import {
    type AdminBackupUiState,
    ensureBackupProbed,
    freshAdminBackupState,
} from './forms/settings-section-admin-backup';
import {
    type AdminFeedOpsUiState,
    ensureFeedOpsProbed,
    freshAdminFeedOpsState,
} from './forms/settings-section-admin-feed-ops';
import { type AdminJobsUiState, ensureJobsProbed, freshAdminJobsState } from './forms/settings-section-admin-jobs';
import { type PanelHost, SETTINGS_SECTIONS } from './sections';
import {
    type AdminStorageUiState,
    ensureAdminProbed,
    freshAdminStorageState,
} from './sections/settings-section-admin-storage';
import { freshSourcePolicyState, type SourcePolicyUiState } from './sections/settings-section-source-policy';
import { freshWeeklyPicksState, type WeeklyPicksUiState } from './sections/settings-section-weekly-picks';
import styles from './settings.css?inline';

/** Install a reactive accessor. Assignments request the same batched paint Lit used to. */
function defineReactive<T>(host: PanelBase, name: string, initial: T): void {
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
 * Settings panel shell: reactive state, paint/focus/draft machinery, and the
 * section registry loop. Concern subclasses add their own delegates and
 * finish the element; only the leaf class is registered as a custom element.
 */
export abstract class PanelBase extends HTMLElement {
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
    declare jobs: AdminJobsUiState;
    declare feedOps: AdminFeedOpsUiState;
    declare backup: AdminBackupUiState;
    declare interestOps: AdminInterestOpsUiState;
    declare searchOps: AdminSearchOpsUiState;
    declare pushOps: AdminPushOpsUiState;
    declare auditOps: AdminAuditOpsUiState;
    declare flagsOps: AdminFlagsOpsUiState;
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
    protected addUrlDraft: string | null = null;
    protected scrapeUrlDraft: string | null = null;
    protected scrapeSelectorDraft: string | null = null;

    constructor() {
        super();
        defineReactive(this, 'theme', 'light' as Theme);
        defineReactive(this, 'readerMode', loadReaderMode());
        defineReactive(this, 'adding', false);
        defineReactive(this, 'busy', false);
        defineReactive(this, 'exportFormat', 'opml' as ExportFormat);
        defineReactive(this, 'migrating', false);
        defineReactive(this, 'status', '');
        defineReactive(this, 'statusError', false);
        defineReactive(this, 'importReportText', '');
        defineReactive(this, 'wk', freshWeeklyPicksState());
        defineReactive(this, 'sp', freshSourcePolicyState());
        defineReactive(this, 'admin', freshAdminStorageState());
        defineReactive(this, 'jobs', freshAdminJobsState());
        defineReactive(this, 'feedOps', freshAdminFeedOpsState());
        defineReactive(this, 'backup', freshAdminBackupState());
        defineReactive(this, 'interestOps', freshAdminInterestOpsState());
        defineReactive(this, 'searchOps', freshAdminSearchOpsState());
        defineReactive(this, 'pushOps', freshAdminPushOpsState());
        defineReactive(this, 'auditOps', freshAdminAuditOpsState());
        defineReactive(this, 'flagsOps', freshAdminFlagsOpsState());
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

    connectedCallback(): void {
        if (!this.bodyEl) this.build();
        this.onConnected();
        this.paint();
        recordUsage('settings_panel_viewed');
    }

    /** Mount-time refresh hook for subclasses (default: nothing extra). */
    protected onConnected(): void {}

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
        const host = this as unknown as PanelHost;
        ensureAdminProbed(host);
        ensureJobsProbed(host);
        ensureFeedOpsProbed(host);
        ensureBackupProbed(host);
        ensureInterestOpsProbed(host);
        ensureSearchOpsProbed(host);
        ensurePushOpsProbed(host);
        ensureAuditOpsProbed(host);
        ensureFlagsOpsProbed(host);
        this.bodyEl.replaceChildren(
            ...SETTINGS_SECTIONS.filter((section) => section.isVisible(host)).map((section) => section.build(host)),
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
}
