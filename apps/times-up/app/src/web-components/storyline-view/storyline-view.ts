import { fetchArticleById } from '../../services/api';
import {
    fetchPrimer,
    fetchStoryline,
    type Primer,
    type Storyline,
    type StorylineEntry,
} from '../../services/api-clusters';
import { navigate } from '../../router';
import { formatDate } from '../../util';
import styles from './storyline-view.css?inline';

export interface StorylineDay {
    dayKey: string;
    label: string;
    entries: StorylineEntry[];
}

/** Group ascending timeline entries by UTC day, preserving order. */
export function groupEntriesByDay(entries: StorylineEntry[]): StorylineDay[] {
    const days: StorylineDay[] = [];
    for (const entry of entries) {
        const dayKey = new Date(entry.publishedAt).toISOString().slice(0, 10);
        const last = days[days.length - 1];
        if (last && last.dayKey === dayKey) last.entries.push(entry);
        else days.push({ dayKey, label: formatDate(entry.publishedAt), entries: [entry] });
    }
    return days;
}

export class StorylineView extends HTMLElement {
    private clusterId = '';
    private storyline: Storyline | null = null;
    private primer: Primer | null = null;
    private loading = true;
    private root: HTMLDivElement | null = null;

    connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.clusterId = this.getAttribute('cluster-id') ?? '';
        this.root = document.createElement('div');
        this.root.className = 'view';
        shadow.appendChild(this.root);
        void this.load();
    }

    private async load() {
        try {
            const [storyline, primer] = await Promise.all([
                fetchStoryline(this.clusterId),
                fetchPrimer(this.clusterId).catch(() => null),
            ]);
            this.storyline = storyline;
            this.primer = primer;
        } catch {
            this.storyline = null;
        }
        this.loading = false;
        this.paint();
    }

    private async open(articleId: string) {
        try {
            const article = await fetchArticleById(articleId);
            if (!this.isConnected) return;
            this.dispatchEvent(
                new CustomEvent('open-article', {
                    detail: { article, index: 0, items: [article] },
                    bubbles: true,
                    composed: true,
                }),
            );
        } catch {
            // A storyline source may have been removed since clustering.
        }
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        const toolbar = document.createElement('div');
        toolbar.className = 'toolbar';
        const back = document.createElement('button');
        back.className = 'btn';
        back.textContent = '← All articles';
        back.addEventListener('click', () => navigate({ kind: 'all' }));
        toolbar.appendChild(back);
        const heading = document.createElement('h2');
        heading.textContent = this.storyline?.cluster.label ?? 'Storyline';
        toolbar.appendChild(heading);
        this.root.appendChild(toolbar);
        if (this.loading) {
            this.root.appendChild(this.message('Loading storyline…'));
            return;
        }
        if (!this.storyline) {
            this.root.appendChild(this.message('This storyline is no longer available.'));
            return;
        }
        this.root.appendChild(this.metaLine());
        const primerCard = this.primer ? buildPrimerCard(this.primer, (id) => void this.open(id)) : null;
        if (primerCard) this.root.appendChild(primerCard);
        const stands = this.standsNowCard();
        if (stands) this.root.appendChild(stands);
        this.root.appendChild(this.timeline());
    }

    private message(text: string): HTMLDivElement {
        const node = document.createElement('div');
        node.className = 'empty';
        node.textContent = text;
        return node;
    }

    private metaLine(): HTMLDivElement {
        const data = this.storyline;
        const node = document.createElement('div');
        node.className = 'meta-line';
        if (!data) return node;
        node.textContent = `${data.totalMembers} articles · ${data.timeline.length} key updates · first seen ${formatDate(data.cluster.firstSeen)}`;
        return node;
    }

    private standsNowCard(): HTMLElement | null {
        const stands = this.storyline?.standsNow;
        if (!stands) return null;
        const card = document.createElement('section');
        card.className = 'stands-now';
        const heading = document.createElement('h3');
        heading.textContent = 'Where this stands now';
        card.appendChild(heading);
        const summary = document.createElement('p');
        summary.className = 'stands-summary';
        summary.textContent = `Latest activity ${formatDate(stands.latestAt)} · ${stands.sourceCount} source${stands.sourceCount === 1 ? '' : 's'} in view`;
        card.appendChild(summary);
        if (stands.recent.length) {
            const list = document.createElement('ul');
            list.className = 'stands-recent';
            for (const recent of stands.recent) {
                const item = document.createElement('li');
                const button = document.createElement('button');
                button.className = 'stands-recent-title';
                button.type = 'button';
                button.textContent = recent.title;
                button.addEventListener('click', () => void this.open(recent.articleId));
                item.appendChild(button);
                list.appendChild(item);
            }
            card.appendChild(list);
        }
        return card;
    }

    private timeline(): HTMLElement {
        const data = this.storyline;
        const section = document.createElement('section');
        section.className = 'timeline';
        if (!data || data.timeline.length === 0) {
            section.appendChild(this.message('No key updates in your library for this story yet.'));
            return section;
        }
        for (const day of groupEntriesByDay(data.timeline)) {
            const heading = document.createElement('h3');
            heading.className = 'timeline-day';
            heading.textContent = day.label;
            section.appendChild(heading);
            const list = document.createElement('ol');
            list.className = 'timeline-list';
            for (const entry of day.entries) list.appendChild(this.entryRow(entry));
            section.appendChild(list);
        }
        return section;
    }

    private entryRow(entry: StorylineEntry): HTMLLIElement {
        const li = document.createElement('li');
        li.className = 'timeline-entry';
        const head = document.createElement('div');
        head.className = 'entry-head';
        for (const label of entryBadges(entry)) {
            const badge = document.createElement('span');
            badge.className = 'entry-badge';
            badge.textContent = label;
            head.appendChild(badge);
        }
        const source = document.createElement('span');
        source.className = 'entry-source';
        source.textContent = entry.feedTitle ?? '';
        head.appendChild(source);
        li.appendChild(head);
        const open = document.createElement('button');
        open.className = 'entry-title';
        open.type = 'button';
        open.textContent = entry.title;
        open.addEventListener('click', () => void this.open(entry.articleId));
        li.appendChild(open);
        if (entry.summary) {
            const summary = document.createElement('p');
            summary.className = 'entry-summary';
            summary.textContent = entry.summary;
            li.appendChild(summary);
        }
        return li;
    }
}

function entryBadges(entry: StorylineEntry): string[] {
    const badges: string[] = [];
    if (entry.origin) badges.push('Origin');
    if (entry.newSource) badges.push('New source');
    if (entry.key && !entry.origin) badges.push('Key update');
    return badges;
}

/** Catch-me-up primer card: five essential cited rows, oldest first. */
export function buildPrimerCard(primer: Primer, onOpen: (articleId: string) => void): HTMLElement {
    const card = document.createElement('section');
    card.className = 'primer-card';
    const heading = document.createElement('h3');
    heading.textContent = 'Catch-me-up primer';
    card.appendChild(heading);
    const meta = document.createElement('p');
    meta.className = 'primer-meta';
    meta.textContent = `${primer.cached ? 'Cached' : 'Generated'} ${formatDate(primer.generatedAt)} · ${primer.sourceCount} source${primer.sourceCount === 1 ? '' : 's'}`;
    card.appendChild(meta);
    if (primer.essential.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'primer-empty';
        empty.textContent = 'No essential rows in your library for this story yet.';
        card.appendChild(empty);
        return card;
    }
    const list = document.createElement('ol');
    list.className = 'primer-list';
    for (const row of primer.essential) list.appendChild(buildPrimerRow(row, onOpen));
    card.appendChild(list);
    return card;
}

function buildPrimerRow(row: Primer['essential'][number], onOpen: (articleId: string) => void): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'primer-row';
    const head = document.createElement('div');
    head.className = 'primer-row-head';
    const badge = document.createElement('span');
    badge.className = 'primer-role';
    badge.textContent = row.role;
    const source = document.createElement('span');
    source.className = 'primer-source';
    source.textContent = row.feedTitle ?? '';
    head.append(badge, source);
    li.appendChild(head);
    const open = document.createElement('button');
    open.className = 'primer-title';
    open.type = 'button';
    open.textContent = row.title;
    open.addEventListener('click', () => onOpen(row.articleId));
    li.appendChild(open);
    if (row.excerpt) {
        const excerpt = document.createElement('p');
        excerpt.className = 'primer-excerpt';
        excerpt.textContent = row.excerpt;
        li.appendChild(excerpt);
    }
    return li;
}

customElements.define('storyline-view', StorylineView);
