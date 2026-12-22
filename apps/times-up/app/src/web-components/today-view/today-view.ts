import { fetchLibrary, fetchSavedArticlesList } from '../../packages/data/query';
import { safeHttpUrl } from '../../services/feeds/parser';
import { articleImage } from '../../services/content/image';
import { articleVideo, watchUrlFor } from '../../services/content/video';
import { markShownRead } from '../../packages/data/mutations';
import { domainOf } from '../../services/url';
import { formatDate } from '../../packages/util/dates';
import { readMinutes } from '../../packages/util/reading-time';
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
import '../lazy-img/lazy-img';
import { LazyMedia } from '../lazy-media';
import '../video-header/video-header';
import type { Article, Feed, Folder } from '../../packages/core/types';
import {
    bookmarkButton as buildBookmarkButton,
    onArticleStarred as applyArticleStarred,
    refreshBookmarks as applySavedArticles,
    starButton as buildStarButton,
} from './today-view-actions';
import { chevronIcon, cleanSummary, element, updateExpandHandle } from './today-view-dom';
import styles from './today-view.css?inline';
import { articlesApi } from '../../services/api';
import { excerptsApi } from '../../services/api/articles/api-excerpts';

/** Today's Feedly-shaped view: one capped section per folder, newest first. */
export class TodayView extends HTMLElement {
    articles: Article[] = [];
    private folders: Folder[] = [];
    private feeds: Feed[] = [];
    savedIds = new Set<string>();
    private settings: TodaySettings = loadTodaySettings();
    private clock = new TodayClock(() => {
        this.promoted.reset(this.clock.today);
        void this.load();
    });
    private loading = true;
    private failed = false;
    root: HTMLDivElement | null = null;
    private generation = 0;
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
        this.settings = this.folders.length
            ? pruneTodaySettings(
                  stored,
                  this.folders.map((f) => f.id),
              )
            : stored;
        this.paint();
    };

    private onFeedsRefreshed = (): void => {
        void this.load();
    };

    private onDataChanged = (): void => {
        void this.load();
    };

    private async load(): Promise<void> {
        const gen = ++this.generation;
        this.loading = true;
        this.failed = false;
        this.paint();
        try {
            const [library, page, saved] = await Promise.all([
                fetchLibrary(),
                articlesApi.page({ since: this.clock.today.getTime(), sort: 'newest', limit: 10_000 }),
                fetchSavedArticlesList().catch(() => []),
                this.promoted.load(),
            ]);
            if (gen !== this.generation || !this.isConnected) return;
            this.folders = library.folders;
            this.feeds = library.feeds;
            this.articles = page.items;
            this.savedIds = new Set(saved.map((item) => item.articleId).filter((id): id is string => Boolean(id)));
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

    private openArticle(article: Article): void {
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
            const items = await fetchSavedArticlesList();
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
        if (view === 'medium') return this.medium(article);
        if (view === 'cards') return this.card(article);
        if (view === 'headline') return this.headline(article);
        return this.detailed(article);
    }

    private unreadDot(article: Article): HTMLElement | null {
        return article.read === 0 ? element('span', 'unread-dot') : null;
    }

    private titleButton(article: Article, className: string): HTMLElement {
        const button = element('button', `${className} title-open`, article.title);
        button.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openArticle(article);
        });
        return button;
    }

    private starButton(article: Article, className = 'star'): HTMLElement {
        return buildStarButton(this, article, className);
    }

    private bookmarkButton(article: Article): HTMLElement {
        return buildBookmarkButton(this, article);
    }

    private meta(article: Article): HTMLElement {
        const row = element('div', 'meta');
        const feed = this.feeds.find((f) => f.id === article.feedId);
        if (feed) row.appendChild(element('span', 'feed-label', feed.title));
        row.appendChild(element('span', undefined, domainOf(article.link)));
        row.appendChild(element('span', undefined, formatDate(article.published)));
        if (article.author) row.appendChild(element('span', undefined, `by ${article.author}`));
        const link = safeHttpUrl(article.link);
        if (link) {
            const a = element('a', 'orig-link', 'original ↗');
            a.href = link;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            row.appendChild(a);
        }
        return row;
    }

    /** pointer-only: the row body opens on pointer; the title button is the keyboard path. */
    private medium(article: Article): HTMLElement {
        const row = element('article', `medium-row ${article.read ? 'read' : ''}`);
        row.addEventListener('click', () => this.openArticle(article));
        const copy = element('div', 'medium-copy');
        const eyebrow = element('div', 'medium-eyebrow');
        const dot = this.unreadDot(article);
        if (dot) eyebrow.appendChild(dot);
        const feed = this.feeds.find((f) => f.id === article.feedId);
        if (feed) eyebrow.appendChild(element('span', 'feed-label', feed.title));
        eyebrow.appendChild(element('span', undefined, domainOf(article.link)));
        eyebrow.appendChild(element('span', undefined, formatDate(article.published)));
        const top = element('div', 'medium-top');
        top.appendChild(this.titleButton(article, 'medium-title'));
        copy.appendChild(eyebrow);
        copy.appendChild(top);
        const summary = cleanSummary(article.summary);
        if (summary) copy.appendChild(element('p', 'medium-summary', summary));
        const footer = element('div', 'medium-footer');
        const minutes = readMinutes(article.content, article.summary, article.bodyWords);
        if (minutes > 0) footer.appendChild(element('span', 'read-time', `${minutes} min read`));
        const link = safeHttpUrl(article.link);
        if (link) {
            const a = element('a', 'orig-link', 'original ↗');
            a.href = link;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.addEventListener('click', (e) => e.stopPropagation());
            footer.appendChild(a);
        }
        copy.appendChild(footer);
        row.appendChild(copy);
        const media = element('div', 'medium-media');
        const image = articleImage(article, feed?.icon);
        media.appendChild(new LazyMedia('medium-img', article, image).build());
        row.appendChild(media);
        const actions = element('div', 'medium-actions');
        actions.appendChild(this.starButton(article, 'star star-overlay'));
        actions.appendChild(this.bookmarkButton(article));
        row.appendChild(actions);
        let expandHandle: HTMLButtonElement | undefined;
        if (summary || article.content) {
            const expand = element('button', 'expand-handle');
            expandHandle = expand;
            expand.type = 'button';
            expand.disabled = true;
            expand.dataset['direction'] = 'down';
            expand.appendChild(chevronIcon('down'));
            expand.setAttribute('aria-label', 'Show more');
            expand.setAttribute('aria-expanded', 'false');
            expand.addEventListener('click', (e) => {
                e.stopPropagation();
                const expanded = row.classList.toggle('expanded');
                const direction = expanded ? 'up' : 'down';
                expand.dataset['direction'] = direction;
                expand.replaceChildren(chevronIcon(direction));
                expand.setAttribute('aria-label', expanded ? 'Show less' : 'Show more');
                expand.setAttribute('aria-expanded', String(expanded));
            });
            row.appendChild(expand);
            updateExpandHandle(row, expand);
        }
        if (!summary) void this.excerptInto(copy, article, 'row-excerpt medium-excerpt', expandHandle);
        return row;
    }

    /** pointer-only: the row body opens on pointer; the title button is the keyboard path. */
    private detailed(article: Article): HTMLElement {
        const row = element('div', `row ${article.read ? 'read' : ''}`);
        row.addEventListener('click', () => this.openArticle(article));
        const body = element('div', 'detail-body');
        const image = articleImage(article);
        if (image) {
            const img = element('img', 'detail-img');
            img.src = image;
            img.alt = '';
            img.loading = 'lazy';
            body.appendChild(img);
        }
        const text = element('div', 'detail-text');
        const top = element('div', 'row-top');
        const dot = this.unreadDot(article);
        if (dot) top.appendChild(dot);
        top.appendChild(this.titleButton(article, 'title'));
        top.appendChild(this.starButton(article));
        text.appendChild(top);
        text.appendChild(this.meta(article));
        const detailSummary = cleanSummary(article.summary);
        if (detailSummary) text.appendChild(element('div', 'summary', detailSummary));
        body.appendChild(text);
        row.appendChild(body);
        void this.excerptInto(row, article);
        return row;
    }

    /** pointer-only: the row body opens on pointer; the title button is the keyboard path. */
    private headline(article: Article): HTMLElement {
        const row = element('div', `row headline ${article.read ? 'read' : ''}`);
        row.addEventListener('click', () => this.openArticle(article));
        const top = element('div', 'row-top');
        const dot = this.unreadDot(article);
        if (dot) top.appendChild(dot);
        const feed = this.feeds.find((f) => f.id === article.feedId);
        if (feed) top.appendChild(element('span', 'feed-label', feed.title));
        top.appendChild(this.titleButton(article, 'title'));
        top.appendChild(element('span', 'headline-date', formatDate(article.published)));
        top.appendChild(this.starButton(article));
        row.appendChild(top);
        return row;
    }

    /** pointer-only: the card body opens on pointer; the title button is the keyboard path. */
    private card(article: Article): HTMLElement {
        const card = element('div', `grid-card ${article.read ? 'read' : ''}`);
        card.addEventListener('click', () => this.openArticle(article));
        const media = element('div', 'grid-card-media');
        const video = articleVideo(article);
        const link = safeHttpUrl(article.link);
        if (video) {
            const header = document.createElement('video-header') as HTMLElement & {
                video: typeof video;
                videoTitle: string;
                videoLink: string | undefined;
            };
            header.className = 'grid-card-img';
            header.video = video;
            header.videoTitle = article.title;
            header.videoLink = watchUrlFor(video, link);
            media.appendChild(header);
        } else {
            const feed = this.feeds.find((f) => f.id === article.feedId);
            media.appendChild(new LazyMedia('grid-card-img', article, articleImage(article, feed?.icon)).build());
        }
        card.appendChild(media);
        const body = element('div', 'grid-card-body');
        const titleRow = element('div', 'grid-card-title-row');
        const dot = this.unreadDot(article);
        if (dot) titleRow.appendChild(dot);
        titleRow.appendChild(this.titleButton(article, 'grid-card-title'));
        titleRow.appendChild(this.starButton(article));
        body.appendChild(titleRow);
        const cardSummary = cleanSummary(article.summary);
        if (cardSummary) body.appendChild(element('div', 'grid-card-summary', cardSummary));
        body.appendChild(this.meta(article));
        card.appendChild(body);
        void this.excerptInto(card, article);
        return card;
    }

    private async excerptInto(
        host: HTMLElement,
        article: Article,
        className = 'row-excerpt',
        handle?: HTMLButtonElement,
    ): Promise<void> {
        const gen = this.generation;
        try {
            const text = await excerptsApi.article(article.id);
            if (gen !== this.generation || !this.isConnected || !text) return;
            const node = element('div', className, text);
            host.appendChild(node);
            if (handle) updateExpandHandle(handle.parentElement ?? node, handle);
        } catch {
            // Excerpt is optional; the row keeps its compact shape.
        }
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'today-view': TodayView;
    }
}

customElements.define('today-view', TodayView);
