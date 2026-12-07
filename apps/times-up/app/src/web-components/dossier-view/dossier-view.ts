import { type Dossier, type DossierArticle } from '../../services/api/discover/api-entities';
import { navigate } from '../../packages/core/router';
import { toastError, toastInfo } from '../../services/platform/toast';
import { formatDate } from '../../packages/util/dates';
import { articleDetailApi } from '../../services/api';
import styles from './dossier-view.css?inline';
import { entitiesApi } from '../../services/api/discover/api-entities';

const PERCENT = 100;

/** Relative bar widths (percent) for monthly mention counts. */
export function monthBarPercents(counts: number[]): number[] {
    const max = Math.max(...counts, 1);
    return counts.map((c) => Math.round((c / max) * PERCENT));
}

export class DossierView extends HTMLElement {
    private entityKey = '';
    private dossier: Dossier | null = null;
    private loading = true;
    private root: HTMLDivElement | null = null;

    connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.entityKey = this.getAttribute('entity-key') ?? '';
        this.root = document.createElement('div');
        this.root.className = 'view';
        shadow.appendChild(this.root);
        void this.load();
    }

    private async load() {
        try {
            this.dossier = await entitiesApi.dossier(this.entityKey);
        } catch {
            this.dossier = null;
        }
        this.loading = false;
        this.paint();
    }

    private async open(articleId: string) {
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
            // The mention may have been removed since the dossier was built.
        }
    }

    private async toggleMute() {
        const data = this.dossier;
        if (!data) return;
        try {
            if (data.muted) await entitiesApi.unmute(data.key);
            else await entitiesApi.mute(data.key);
        } catch {
            toastError('Could not update this entity.');
            return;
        }
        await this.load();
    }

    private async forget() {
        const data = this.dossier;
        if (!data) return;
        if (!window.confirm(`Forget ${data.label}? Its dossier will no longer be available.`)) return;
        try {
            await entitiesApi.forget(data.key);
        } catch {
            toastError('Could not forget this entity.');
            return;
        }
        toastInfo(`Forgot ${data.label}`);
        navigate({ kind: 'entities' });
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        this.root.appendChild(this.toolbar());
        if (this.loading) {
            this.root.appendChild(this.message('Loading dossier…'));
            return;
        }
        if (!this.dossier) {
            this.root.appendChild(this.message('This dossier is not available.'));
            return;
        }
        this.root.appendChild(this.statsLine());
        const months = this.monthsSection();
        if (months) this.root.appendChild(months);
        this.root.appendChild(this.articleSection('Key stories', this.dossier.keyStories));
        this.root.appendChild(this.articleSection('Recent mentions', this.dossier.recentMentions));
        const related = this.relatedSection();
        if (related) this.root.appendChild(related);
        const questions = this.questionsSection();
        if (questions) this.root.appendChild(questions);
    }

    private toolbar(): HTMLDivElement {
        const bar = document.createElement('div');
        bar.className = 'toolbar';
        const back = document.createElement('button');
        back.className = 'btn';
        back.textContent = '← Entities';
        back.addEventListener('click', () => navigate({ kind: 'entities' }));
        const heading = document.createElement('h2');
        heading.textContent = this.dossier?.label ?? 'Dossier';
        bar.append(back, heading);
        if (this.dossier) {
            const mute = document.createElement('button');
            mute.className = 'btn';
            mute.type = 'button';
            mute.textContent = this.dossier.muted ? 'Unmute' : 'Mute';
            mute.addEventListener('click', () => void this.toggleMute());
            const forget = document.createElement('button');
            forget.className = 'btn danger';
            forget.type = 'button';
            forget.textContent = 'Forget';
            forget.addEventListener('click', () => void this.forget());
            bar.append(mute, forget);
        }
        return bar;
    }

    private message(text: string): HTMLDivElement {
        const node = document.createElement('div');
        node.className = 'empty';
        node.textContent = text;
        return node;
    }

    private statsLine(): HTMLDivElement {
        const data = this.dossier;
        const node = document.createElement('div');
        node.className = 'stats-line';
        if (!data) return node;
        node.textContent = `${data.kind} · ${data.mentionCount} mentions · ${data.sourceCount} sources · first seen ${formatDate(data.firstSeen)}${data.muted ? ' · muted' : ''}`;
        return node;
    }

    private monthsSection(): HTMLElement | null {
        const data = this.dossier;
        if (!data || data.mentionsByMonth.length === 0) return null;
        const section = document.createElement('section');
        section.className = 'dossier-section';
        const heading = document.createElement('h3');
        heading.textContent = 'Mentions by month';
        section.appendChild(heading);
        const percents = monthBarPercents(data.mentionsByMonth.map((m) => m.count));
        const list = document.createElement('ul');
        list.className = 'month-bars';
        data.mentionsByMonth.forEach((month, i) => {
            const li = document.createElement('li');
            li.className = 'month-row';
            const label = document.createElement('span');
            label.className = 'month-label';
            label.textContent = month.month;
            const bar = document.createElement('span');
            bar.className = 'month-bar';
            const fill = document.createElement('span');
            fill.className = 'month-fill';
            fill.style.width = `${percents[i] ?? 0}%`;
            bar.appendChild(fill);
            const count = document.createElement('span');
            count.className = 'month-count';
            count.textContent = String(month.count);
            li.append(label, bar, count);
            list.appendChild(li);
        });
        section.appendChild(list);
        return section;
    }

    private articleSection(title: string, articles: DossierArticle[]): HTMLElement {
        const section = document.createElement('section');
        section.className = 'dossier-section';
        const heading = document.createElement('h3');
        heading.textContent = title;
        section.appendChild(heading);
        if (articles.length === 0) {
            section.appendChild(this.message('None yet.'));
            return section;
        }
        const list = document.createElement('ul');
        list.className = 'article-list';
        for (const article of articles) list.appendChild(this.articleRow(article));
        section.appendChild(list);
        return section;
    }

    private articleRow(article: DossierArticle): HTMLLIElement {
        const li = document.createElement('li');
        li.className = 'article-row';
        const open = document.createElement('button');
        open.className = 'article-title';
        open.type = 'button';
        open.textContent = article.title;
        open.addEventListener('click', () => void this.open(article.articleId));
        const meta = document.createElement('span');
        meta.className = 'article-meta';
        meta.textContent = `${article.feedTitle ?? ''}${article.feedTitle ? ' · ' : ''}${formatDate(article.publishedAt)}`;
        li.append(open, meta);
        return li;
    }

    private relatedSection(): HTMLElement | null {
        const data = this.dossier;
        if (!data || data.related.length === 0) return null;
        const section = document.createElement('section');
        section.className = 'dossier-section';
        const heading = document.createElement('h3');
        heading.textContent = 'Related entities';
        section.appendChild(heading);
        const chips = document.createElement('div');
        chips.className = 'related-chips';
        for (const rel of data.related) {
            const chip = document.createElement('button');
            chip.className = 'related-chip';
            chip.type = 'button';
            chip.textContent = `${rel.label} (${rel.count})`;
            chip.addEventListener('click', () => navigate({ kind: 'dossier', key: rel.key }));
            chips.appendChild(chip);
        }
        section.appendChild(chips);
        return section;
    }

    private questionsSection(): HTMLElement | null {
        const data = this.dossier;
        if (!data || data.openQuestions.length === 0) return null;
        const section = document.createElement('section');
        section.className = 'dossier-section';
        const heading = document.createElement('h3');
        heading.textContent = 'Open questions';
        section.appendChild(heading);
        const list = document.createElement('ul');
        list.className = 'questions-list';
        for (const question of data.openQuestions) {
            const item = document.createElement('li');
            item.textContent = question;
            list.appendChild(item);
        }
        section.appendChild(list);
        return section;
    }
}

customElements.define('dossier-view', DossierView);
