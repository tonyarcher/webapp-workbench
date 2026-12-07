import { fetchEdition, fetchEditions, fetchLatestEdition, type FrontPageJson } from '../../services/api';
import { correctionsApi, type CorrectionRow } from '../../services/api/articles/api-corrections';
import { buildCorrectionsCard } from '../brief-view/brief-corrections';
import { domainOf } from '../../services/url';
import { formatDate } from '../../packages/util/dates';
import { readMinutes } from '../../packages/util/reading-time';
import type { Article, Edition, EditionExcerpt, EditionMeta, EditionSection } from '../../packages/core/types';
import { partitionLead } from './partition-lead';
import styles from './newspaper-view.css?inline';
import { frontPageApi } from '../../services/api';
import { articleDetailApi } from '../../services/api';

const EDITION_LIMIT = 10;
const RANKED_LIMIT = 10;
const MAX_LEAD_EXCERPTS = 2;

/** Newspaper front page: edition masthead, lead story, section grid, ranked list. */
export class NewspaperView extends HTMLElement {
    private editions: EditionMeta[] = [];
    private current: Edition | null = null;
    private ranked: Article[] = [];
    private corrections: CorrectionRow[] = [];
    private loading = true;
    private root: HTMLDivElement | null = null;

    connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'view';
        shadow.appendChild(this.root);
        void this.load();
    }

    private async load() {
        this.loading = true;
        this.paint();
        try {
            const [nextEditions, corrections, front] = await Promise.all([
                fetchEditions(EDITION_LIMIT).catch(() => [] as EditionMeta[]),
                correctionsApi.list().catch(() => [] as CorrectionRow[]),
                frontPageApi
                    .fetch({ limit: RANKED_LIMIT })
                    .catch(() => ({ generatedAt: 0, articles: [] }) as FrontPageJson),
            ]);
            this.editions = nextEditions;
            this.corrections = corrections;
            this.ranked = front.articles ?? [];
            try {
                const first = this.editions.find((meta) => meta.status === 'ready') ?? this.editions[0];
                if (first === undefined) {
                    this.current = await fetchLatestEdition();
                } else {
                    this.current = await fetchEdition(first.id).catch(() => fetchLatestEdition());
                }
            } catch {
                this.current = null;
            }
        } catch {
            this.current = null;
        }
        this.loading = false;
        this.paint();
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        this.root.appendChild(this.masthead());
        const body = document.createElement('div');
        body.className = 'body';
        body.tabIndex = 0;
        if (this.loading) {
            body.appendChild(this.empty('Loading…'));
        } else {
            const correctionsCard = buildCorrectionsCard({
                corrections: this.corrections,
                onOpenCorrection: (row) => void this.open(row.articleId),
            });
            if (correctionsCard) body.appendChild(correctionsCard);
            if (!this.current) {
                body.appendChild(this.empty('No edition yet.'));
            } else {
                if (this.current.opinion) body.appendChild(this.summaryCard(this.current.opinion));
                const partition = partitionLead(this.current.sections);
                if (partition.lead) body.appendChild(this.leadStory(partition.lead));
                if (partition.rest.length > 0) body.appendChild(this.grid(partition.rest));
            }
            if (this.ranked.length > 0) body.appendChild(this.rankedList());
        }
        this.root.appendChild(body);
    }

    private masthead(): HTMLElement {
        const head = document.createElement('header');
        head.className = 'masthead';
        const name = document.createElement('h2');
        name.className = 'nameplate';
        name.textContent = 'Times Up';
        head.appendChild(name);
        const current = this.current;
        if (!current) return head;
        const parts: string[] = [];
        if (current.generatedAt > 0) parts.push(formatDate(current.generatedAt));
        if (current.windowHours > 0) parts.push(`Last ${current.windowHours} hours`);
        if (parts.length > 0) {
            const dateline = document.createElement('div');
            dateline.className = 'dateline';
            dateline.textContent = parts.join(' · ');
            head.appendChild(dateline);
        }
        if (current.model) {
            const model = document.createElement('div');
            model.className = 'model-line';
            model.textContent = `Model: ${current.model}`;
            head.appendChild(model);
        }
        return head;
    }

    private empty(text: string): HTMLDivElement {
        const node = document.createElement('div');
        node.className = 'empty';
        node.textContent = text;
        return node;
    }

    private summaryCard(text: string): HTMLDivElement {
        const card = document.createElement('div');
        card.className = 'summary-card';
        const head = document.createElement('div');
        head.className = 'head';
        head.textContent = 'Editorial opinion';
        card.appendChild(head);
        const body = document.createElement('p');
        body.className = 'summary-text';
        body.textContent = text;
        card.appendChild(body);
        return card;
    }

    private leadStory(section: EditionSection): HTMLElement {
        const story = document.createElement('article');
        story.className = 'lead';
        const kicker = document.createElement('div');
        kicker.className = 'kicker';
        kicker.textContent = section.topic ?? section.title;
        story.appendChild(kicker);
        const headline = document.createElement('h3');
        headline.className = 'lead-headline';
        headline.textContent = section.title;
        story.appendChild(headline);
        if (section.summary) {
            const deck = document.createElement('p');
            deck.className = 'deck';
            deck.textContent = section.summary;
            story.appendChild(deck);
        }
        const excerpts = section.excerpts ?? [];
        if (excerpts.length > 0) {
            const wrap = document.createElement('div');
            wrap.className = 'lead-excerpts';
            for (const item of excerpts.slice(0, MAX_LEAD_EXCERPTS)) wrap.appendChild(this.excerpt(item));
            story.appendChild(wrap);
        }
        return story;
    }

    private grid(sections: EditionSection[]): HTMLElement {
        const grid = document.createElement('div');
        grid.className = 'grid';
        for (const section of sections) grid.appendChild(this.gridCard(section));
        return grid;
    }

    private gridCard(section: EditionSection): HTMLElement {
        const card = document.createElement('section');
        card.className = 'grid-card';
        const kicker = document.createElement('div');
        kicker.className = 'kicker';
        kicker.textContent = section.topic ?? section.title;
        card.appendChild(kicker);
        const title = document.createElement('h3');
        title.className = 'card-title';
        title.textContent = section.title;
        card.appendChild(title);
        if (section.summary) {
            const summary = document.createElement('p');
            summary.className = 'card-summary';
            summary.textContent = section.summary;
            card.appendChild(summary);
        }
        const first = section.excerpts?.[0];
        if (first) card.appendChild(this.excerpt(first));
        return card;
    }

    private excerpt(item: EditionExcerpt): HTMLButtonElement {
        const button = document.createElement('button');
        button.className = 'excerpt';
        button.type = 'button';
        const cite = document.createElement('span');
        cite.className = 'cite';
        cite.textContent = item.title;
        const text = document.createElement('span');
        text.className = 'excerpt-text';
        text.textContent = item.text;
        button.append(cite, text);
        button.addEventListener('click', () => void this.open(item.articleId));
        return button;
    }

    private rankedList(): HTMLElement {
        const wrap = document.createElement('section');
        wrap.className = 'ranked';
        const heading = document.createElement('h3');
        heading.className = 'ranked-heading';
        heading.textContent = 'Latest ranked stories';
        wrap.appendChild(heading);
        const list = document.createElement('ul');
        list.className = 'list';
        for (const article of this.ranked) {
            const row = document.createElement('li');
            row.className = 'row';
            const title = document.createElement('span');
            title.className = 'title';
            title.textContent = article.title;
            row.appendChild(title);
            const meta = document.createElement('span');
            meta.className = 'meta';
            meta.textContent = `${domainOf(article.link)} · ${formatDate(article.published)} · ${readMinutes(article.content, article.summary, article.bodyWords)} min`;
            row.appendChild(meta);
            list.appendChild(row);
        }
        wrap.appendChild(list);
        return wrap;
    }

    private async open(articleId: string): Promise<void> {
        try {
            const article = await articleDetailApi.byId(articleId);
            if (!this.isConnected) return;
            this.dispatchEvent(
                new CustomEvent('open-article', {
                    detail: { article, index: 0, items: [article] },
                    bubbles: true,
                    composed: true,
                }),
            );
        } catch {
            // A cited source may have been removed since the edition was built.
        }
    }
}

customElements.define('newspaper-view', NewspaperView);

declare global {
    interface HTMLElementTagNameMap {
        'newspaper-view': NewspaperView;
    }
}
