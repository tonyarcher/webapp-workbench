import { getAllArticles } from '../../db/db-query';
import { loadFocusStreak } from '../../services/reading/focus-session';
import { downloadBlob } from '../../services/discover/citation';
import { monthlyRecap, statsCsv, statsJson, summarizeStats } from '../../services/export/stats-export';
import { readMinutes } from '../../packages/util/reading-time';
import type { Article } from '../../packages/core/types';
import styles from './stats-view.css?inline';

const PERCENT = 100;
const MONTH_NAMES = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];

/** `2026-11` renders as `November 2026`. */
function monthLabel(month: string): string {
    const [year, index] = month.split('-');
    const name = MONTH_NAMES[Number(index) - 1] ?? index;
    return `${name} ${year}`;
}

export class StatsView extends HTMLElement {
    private articles: Article[] = [];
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
            this.articles = await getAllArticles();
        } catch {
            this.articles = [];
        }
        this.loading = false;
        this.paint();
    }

    private get readArticles() {
        return this.articles.filter((a) => a.read === 1);
    }
    private get totalMinutes() {
        return this.readArticles.reduce((s, a) => s + readMinutes(a.content, a.summary, a.bodyWords), 0);
    }
    private get finishRate() {
        return this.articles.length ? this.readArticles.length / this.articles.length : 0;
    }
    private get topicMix(): Array<{ topic: string; count: number }> {
        const map = new Map<string, number>();
        for (const a of this.readArticles) {
            const t = a.scores?.topic ?? 'untagged';
            map.set(t, (map.get(t) ?? 0) + 1);
        }
        return [...map.entries()].map(([topic, count]) => ({ topic, count })).sort((a, b) => b.count - a.count);
    }

    private downloadStats(format: 'json' | 'csv'): void {
        const summary = summarizeStats(this.articles, loadFocusStreak().kept);
        const json = format === 'json';
        downloadBlob(
            new Blob([json ? statsJson(summary) : statsCsv(summary)], {
                type: json ? 'application/json' : 'text/csv',
            }),
            `times-up-stats.${format}`,
        );
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        const toolbar = document.createElement('div');
        toolbar.className = 'toolbar';
        const h = document.createElement('h2');
        h.textContent = 'Mastery stats';
        toolbar.appendChild(h);
        if (!this.loading) {
            const actions = document.createElement('div');
            actions.className = 'toolbar-actions';
            for (const format of ['json', 'csv'] as const) {
                const button = document.createElement('button');
                button.className = 'btn';
                button.textContent = `Download ${format.toUpperCase()}`;
                button.addEventListener('click', () => this.downloadStats(format));
                actions.appendChild(button);
            }
            toolbar.appendChild(actions);
        }
        this.root.appendChild(toolbar);
        const body = document.createElement('div');
        body.className = 'body';
        body.tabIndex = 0;
        body.setAttribute('data-setting', 'stats');
        if (this.loading) {
            const empty = document.createElement('div');
            empty.className = 'empty';
            empty.textContent = 'Loading…';
            body.appendChild(empty);
        } else {
            const grid = document.createElement('div');
            grid.className = 'grid';
            const streak = loadFocusStreak();
            const cards = [
                { label: 'Minutes read', value: String(this.totalMinutes) },
                { label: 'Finish rate', value: `${Math.round(this.finishRate * PERCENT)}%` },
                { label: 'Articles read', value: `${this.readArticles.length} / ${this.articles.length}` },
                { label: 'Focus streak', value: String(streak.kept) },
            ];
            for (const c of cards) {
                const card = document.createElement('div');
                card.className = 'card';
                const label = document.createElement('span');
                label.className = 'label';
                label.textContent = c.label;
                const value = document.createElement('span');
                value.className = 'value';
                value.textContent = c.value;
                card.appendChild(label);
                card.appendChild(value);
                grid.appendChild(card);
            }
            body.appendChild(grid);
            const h3 = document.createElement('h3');
            h3.textContent = 'Topic mix';
            h3.tabIndex = -1;
            h3.setAttribute('data-setting', 'topic-mix');
            body.appendChild(h3);
            if (!this.topicMix.length) {
                const empty = document.createElement('div');
                empty.className = 'empty';
                empty.textContent = 'No read articles yet.';
                body.appendChild(empty);
            } else {
                const ul = document.createElement('ul');
                ul.className = 'topics';
                for (const t of this.topicMix) {
                    const li = document.createElement('li');
                    const topic = document.createElement('span');
                    topic.className = 'topic';
                    topic.textContent = t.topic;
                    const count = document.createElement('span');
                    count.className = 'count';
                    count.textContent = String(t.count);
                    li.appendChild(topic);
                    li.appendChild(count);
                    ul.appendChild(li);
                }
                body.appendChild(ul);
            }
            const recapHeading = document.createElement('h3');
            recapHeading.textContent = 'Monthly recap';
            recapHeading.tabIndex = -1;
            recapHeading.setAttribute('data-setting', 'monthly-recap');
            body.appendChild(recapHeading);
            const recap = monthlyRecap(this.articles);
            if (!recap.length) {
                const empty = document.createElement('div');
                empty.className = 'empty';
                empty.textContent = 'No timestamped reads yet. Monthly recaps fill in as you read.';
                body.appendChild(empty);
            } else {
                const ul = document.createElement('ul');
                ul.className = 'topics';
                for (const entry of recap) {
                    const li = document.createElement('li');
                    const month = document.createElement('span');
                    month.className = 'topic';
                    month.textContent = monthLabel(entry.month);
                    const count = document.createElement('span');
                    count.className = 'count';
                    count.textContent = `${entry.articlesRead} read · ${entry.minutesRead} min${entry.topTopic ? ` · ${entry.topTopic}` : ''}`;
                    li.appendChild(month);
                    li.appendChild(count);
                    ul.appendChild(li);
                }
                body.appendChild(ul);
            }
        }
        this.root.appendChild(body);
    }
}

customElements.define('stats-view', StatsView);
