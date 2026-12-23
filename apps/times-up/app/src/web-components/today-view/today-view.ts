import { queryClient, savedArticlesKey } from '../../packages/data/query';
import { fetchSavedArticlesList } from '../../packages/data/query';
import { cachedTodayPage, loadTodayData } from './today-view-data';
import { markShownRead } from '../../packages/data/mutations';
import {
    loadTodaySettings,
    pruneTodaySettings,
    saveTodaySettings,
    type TodayListView,
    type TodaySettings,
} from '../../services/brief/today-settings';
import { buildTodaySections, visibleTodayArticles, type TodaySection } from '../../services/brief/today';
import { openPromotedArticle, TodayPromotedController } from './today-view-promoted';
import { TodayClock } from './today-view-clock';
import { buildCoverageBar } from './today-view-coverage';
import type { Article, Feed, Folder } from '../../packages/core/types';
import { onArticleStarred as applyArticleStarred, refreshBookmarks as applySavedArticles } from './today-view-actions';
import { element } from './today-view-dom';
import { renderTodayItem } from './today-view-items';
import styles from './today-view.css?inline';

/** Today's Feedly-shaped view: one capped section per folder, newest first. */
export class TodayView extends HTMLElement {
    articles: Article[] = [];
    private folders: Folder[] = [];
    feeds: Feed[] = [];
    savedIds = new Set<string>();
    private settings: TodaySettings = loadTodaySettings();
    private clock = new TodayClock(() => {
        this.promoted.reset(this.clock.today);
        void this.load();
    });
    private loading = true;
    private failed = false;
    root: HTMLDivElement | null = null;
    generation = 0;
    private promoted = new TodayPromotedController(
        () => this.clock.today,
        () => this.paint(),
    );

    connectedCallback(): void {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = element('div', 'view');
        shadow.appendChild(this.root);
        window.addEventListener('today-settings-changed', this.onSettingsChanged);
        window.addEventListener('feeds-refreshed', this.onFeedsRefreshed);
        window.addEventListener('article-read', this.onDataChanged);
        window.addEventListener('article-starred', this.onArticleStarred);
        window.addEventListener('saved-articles-changed', this.onSavedArticlesChanged);
        this.clock.start();
        void this.load();
    }

    disconnectedCallback(): void {
        this.generation++;
        this.clock.stop();
        window.removeEventListener('today-settings-changed', this.onSettingsChanged);
        window.removeEventListener('feeds-refreshed', this.onFeedsRefreshed);
        window.removeEventListener('article-read', this.onDataChanged);
        window.removeEventListener('article-starred', this.onArticleStarred);
        window.removeEventListener('saved-articles-changed', this.onSavedArticlesChanged);
    }

    private onSettingsChanged = (): void => {
        const stored = loadTodaySettings();
        // Only prune when folders are known; pruning against [] during the
        // first load would drop exclusions the reader just set in the menu.
        const next = this.folders.length
            ? pruneTodaySettings(
                  stored,
                  this.folders.map((f) => f.id),
              )
            : stored;
        const previous = this.settings;
        this.settings = next;
        // Only the fields the aggregate request carries need a refetch;
        // per-folder cap and list view are applied locally at paint time.
        const homeChanged =
            previous.unreadOnly !== next.unreadOnly ||
            previous.interestingFirst !== next.interestingFirst ||
            previous.excludedFolderIds.join('\u0000') !== next.excludedFolderIds.join('\u0000');
        if (homeChanged) void this.load(true);
        else this.paint();
    };

    private onFeedsRefreshed = (): void => {
        void this.load(true);
    };

    private onDataChanged = async (): Promise<void> => {
        // A read flip changes rows this page already cached. Drop the home
        // aggregate so the reload sees it; saved articles and the promoted
        // lane did not change.
        await queryClient.invalidateQueries({ queryKey: ['home'] });
        await this.load();
    };

    private async load(force = false): Promise<void> {
        const gen = ++this.generation;
        const since = this.clock.today.getTime();
        if (!force && !(await cachedTodayPage(since, this.settings))) {
            this.loading = true;
            this.failed = false;
            this.paint();
        }
        try {
            const data = await loadTodayData(since, this.promoted, force, this.settings);
            if (gen !== this.generation || !this.isConnected) return;
            this.folders = data.folders;
            this.feeds = data.feeds;
            this.articles = data.articles;
            this.savedIds = new Set(data.saved.map((item) => item.articleId).filter((id): id is string => Boolean(id)));
            this.settings = pruneTodaySettings(
                loadTodaySettings(),
                this.folders.map((f) => f.id),
            );
        } catch {
            if (gen !== this.generation || !this.isConnected) return;
            this.failed = true;
            this.articles = [];
        }
        this.loading = false;
        this.paint();
    }

    private sections(): TodaySection[] {
        return buildTodaySections(
            this.articles,
            this.feeds,
            this.folders,
            this.settings.excludedFolderIds,
            this.settings.perFolder,
            this.settings.unreadOnly,
            this.settings.interestingFirst,
        );
    }

    /** Same visible set as j/k navigation: dedupe a feed shared by folders. */
    private visibleArticles(): Article[] {
        return visibleTodayArticles(this.sections());
    }

    private persist(next: TodaySettings): void {
        this.settings = next;
        saveTodaySettings(next);
        window.dispatchEvent(new CustomEvent('today-settings-changed'));
    }

    openArticle(article: Article): void {
        const items = this.visibleArticles();
        this.dispatchEvent(
            new CustomEvent('open-article', {
                detail: {
                    article,
                    index: items.findIndex((a) => a.id === article.id),
                    items,
                },
                bubbles: true,
                composed: true,
            }),
        );
    }

    private onArticleStarred = (e: Event): void => applyArticleStarred(this, e);

    private onSavedArticlesChanged = async (): Promise<void> => {
        const gen = this.generation;
        try {
            await queryClient.invalidateQueries({ queryKey: savedArticlesKey });
            const items = await queryClient.fetchQuery({
                queryKey: savedArticlesKey,
                queryFn: () => fetchSavedArticlesList(),
            });
            if (gen !== this.generation || !this.isConnected) return;
            applySavedArticles(this, items);
        } catch {
            // Keep the last known bookmark state on a transient failure.
        }
    };

    private async onMarkShownRead(): Promise<void> {
        const ids = this.visibleArticles()
            .filter((a) => a.read === 0)
            .map((a) => a.id);
        if (!ids.length) return;
        const ok = await markShownRead(ids);
        if (!ok || !this.isConnected) return;
        await this.load();
        this.scrollTo({ top: 0, behavior: 'auto' });
    }

    private async onMarkSectionRead(section: TodaySection): Promise<void> {
        const ids = section.articles.filter((a) => a.read === 0).map((a) => a.id);
        if (!ids.length) return;
        const ok = await markShownRead(ids);
        if (!ok || !this.isConnected) return;
        await this.load();
    }

    private paint(): void {
        if (!this.root) return;
        const toolbar = element('div', 'toolbar');
        toolbar.appendChild(element('h2', undefined, 'Today'));
        toolbar.appendChild(
            element(
                'span',
                'date',
                this.clock.today.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }),
            ),
        );
        const viewLabel = element('label', 'view-mode');
        const select = element('select');
        for (const entry of [
            { value: 'medium', label: 'Medium' },
            { value: 'detailed', label: 'Detailed List' },
            { value: 'headline', label: 'Headline View' },
            { value: 'cards', label: 'Cards' },
        ]) {
            const option = element('option', undefined, entry.label);
            option.value = entry.value;
            select.appendChild(option);
        }
        select.value = this.settings.listView;
        select.addEventListener('change', () =>
            this.persist({ ...this.settings, listView: select.value as TodayListView }),
        );
        viewLabel.appendChild(select);
        toolbar.appendChild(viewLabel);
        const mark = element('button', 'btn', 'Mark shown as read');
        mark.disabled = this.visibleArticles().every((a) => a.read !== 0);
        mark.addEventListener('click', () => void this.onMarkShownRead());
        toolbar.appendChild(mark);

        const body = element('div', `body ${this.settings.listView}`);
        body.tabIndex = 0;
        const content = this.bodyContent();
        if (content) body.appendChild(content);
        const markEnd = element('div', 'mark-end');
        const endBtn = element('button', 'mark-end-btn', 'Mark shown as read');
        endBtn.disabled = mark.disabled;
        endBtn.addEventListener('click', () => void this.onMarkShownRead());
        markEnd.appendChild(endBtn);
        body.appendChild(markEnd);

        this.root.replaceChildren(toolbar, body);
    }

    private bodyContent(): HTMLElement | null {
        if (this.failed) return element('div', 'empty', "Could not load today's articles.");
        if (this.loading) return element('div', 'empty', 'Loading…');
        const promoted = this.promoted.build((row) => void openPromotedArticle(this, row));
        const sections = this.sections();
        if (!promoted && !sections.length) {
            if (!this.folders.length)
                return element('div', 'empty', 'No folders yet. Import an OPML file to create some.');
            if (this.settings.excludedFolderIds.length === this.folders.length) {
                return element(
                    'div',
                    'empty',
                    "All folders are hidden. Tick some back on in Today's ⋯ menu in the sidebar.",
                );
            }
            return element(
                'div',
                'empty',
                this.settings.unreadOnly
                    ? 'Nothing unread today in these folders.'
                    : 'Nothing published today in these folders yet. Hit Refresh to sync.',
            );
        }
        const wrap = element('div', 'sections');
        if (promoted) wrap.appendChild(promoted);
        for (const section of sections) wrap.appendChild(this.section(section));
        return wrap;
    }

    private section(section: TodaySection): HTMLElement {
        const out = element('section', 'today-section');
        const headRow = element('div', 'section-head-row');
        headRow.appendChild(element('h3', 'section-head', section.folder.title));
        const unreadCount = section.articles.filter((a) => a.read === 0).length;
        const markBtn = element('button', 'section-mark-btn', 'Mark read');
        markBtn.disabled = unreadCount === 0;
        markBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            void this.onMarkSectionRead(section);
        });
        headRow.appendChild(markBtn);
        out.appendChild(headRow);
        out.appendChild(buildCoverageBar(section.articles, this.feeds));
        const list = element('div', `section-articles ${this.settings.listView}`);
        for (const article of section.articles) {
            list.appendChild(this.item(article, this.settings.listView));
        }
        out.appendChild(list);
        return out;
    }

    private item(article: Article, view: TodayListView): HTMLElement {
        return renderTodayItem(this, article, view);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'today-view': TodayView;
    }
}

customElements.define('today-view', TodayView);
