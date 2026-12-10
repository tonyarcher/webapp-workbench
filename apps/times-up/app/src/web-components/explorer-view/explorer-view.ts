import { type FacetResponse } from '../../services/api/discover/api-facets';
import {
    composeFacetQuery,
    toggleFacetChoice,
    type FacetChoice,
    type FacetSelection,
} from '../../services/discover/facet-query';
import { navigate } from '../../packages/core/router';
import { toastError, toastInfo } from '../../services/platform/toast';
import type { Article } from '../../packages/core/types';
import { domainOf } from '../../services/url';
import { formatDate } from '../../packages/util/dates';
import styles from './explorer-view.css?inline';
import { libraryApi } from '../../services/api';
import { articlesApi } from '../../services/api';
import { articleDetailApi } from '../../services/api';
import { facetsApi } from '../../services/api/discover/api-facets';

export class ExplorerView extends HTMLElement {
    private qText = '';
    private facets: FacetResponse | null = null;
    private selection: FacetSelection = {};
    private results: Article[] = [];
    private loading = true;
    private error = '';
    private searchGen = 0;
    private root: HTMLDivElement | null = null;

    connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'view';
        shadow.appendChild(this.root);
        void this.search();
    }

    private composedQuery(): string {
        return composeFacetQuery(this.qText, this.selection);
    }

    private async search() {
        const gen = ++this.searchGen;
        this.loading = true;
        this.error = '';
        this.paint();
        try {
            const facets = await facetsApi.facets(this.qText);
            if (gen !== this.searchGen) return;
            this.facets = facets;
            await this.loadResults(gen);
        } catch {
            if (gen === this.searchGen) this.error = 'Could not load the explorer. Try Refresh.';
        }
        if (gen !== this.searchGen) return;
        this.loading = false;
        this.paint();
    }

    private async loadResults(gen: number): Promise<boolean> {
        const query = this.composedQuery();
        const page = await articlesApi.page({
            scope: 'all',
            q: query || undefined,
            sort: 'newest',
            limit: 50,
        });
        if (gen !== this.searchGen) return false;
        this.results = page.items;
        return true;
    }

    private async applySelection(next: FacetSelection) {
        const gen = ++this.searchGen;
        this.selection = next;
        this.error = '';
        this.loading = true;
        this.paint();
        try {
            await this.loadResults(gen);
        } catch {
            if (gen === this.searchGen) this.error = 'Could not load results for this facet set.';
        }
        if (gen !== this.searchGen) return;
        this.loading = false;
        this.paint();
    }

    private async saveSmartFolder() {
        const query = this.composedQuery();
        if (!query) {
            toastError('Enter text or pick a facet first.');
            return;
        }
        const title = window.prompt('Smart folder name', this.qText.trim() || 'Smart folder')?.trim();
        if (!title) return;
        try {
            await libraryApi.addSavedSearch({ title, query, scopeKind: 'all' });
            toastInfo(`Saved smart folder \u201c${title}\u201d`);
        } catch {
            toastError('Could not save this smart folder.');
        }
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
            // The row may have been removed since the search ran.
        }
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        this.root.appendChild(this.toolbar());
        this.root.appendChild(this.searchRow());
        if (this.error) {
            const error = document.createElement('p');
            error.className = 'error';
            error.setAttribute('role', 'alert');
            error.textContent = this.error;
            this.root.appendChild(error);
        }
        const layout = document.createElement('div');
        layout.className = 'explorer-layout';
        layout.append(this.facetPanel(), this.resultsSection());
        this.root.appendChild(layout);
    }

    private toolbar(): HTMLDivElement {
        const bar = document.createElement('div');
        bar.className = 'toolbar';
        const back = document.createElement('button');
        back.className = 'btn';
        back.textContent = '← All articles';
        back.addEventListener('click', () => navigate({ kind: 'all' }));
        const heading = document.createElement('h2');
        heading.textContent = 'Explore the library';
        bar.append(back, heading);
        return bar;
    }

    private searchRow(): HTMLDivElement {
        const row = document.createElement('div');
        row.className = 'search-row';
        const input = document.createElement('input');
        input.className = 'search-input';
        input.type = 'search';
        input.placeholder = 'Search everything your feeds published…';
        input.value = this.qText;
        input.setAttribute('aria-label', 'Explorer search text');
        input.addEventListener('input', () => {
            this.qText = input.value;
        });
        input.addEventListener('keydown', (e) => {
            if ((e as KeyboardEvent).key === 'Enter') void this.search();
        });
        const searchBtn = document.createElement('button');
        searchBtn.className = 'btn';
        searchBtn.type = 'button';
        searchBtn.textContent = 'Search';
        searchBtn.addEventListener('click', () => void this.search());
        const saveBtn = document.createElement('button');
        saveBtn.className = 'btn';
        saveBtn.type = 'button';
        saveBtn.textContent = 'Save smart folder';
        saveBtn.addEventListener('click', () => void this.saveSmartFolder());
        row.append(input, searchBtn, saveBtn);
        return row;
    }

    private facetPanel(): HTMLElement {
        const panel = document.createElement('aside');
        panel.className = 'facets';
        panel.setAttribute('aria-label', 'Facets');
        if (this.loading && !this.facets) {
            panel.appendChild(this.note('Loading facets…'));
            return panel;
        }
        if (!this.facets) {
            panel.appendChild(this.note('Facets unavailable — text search still works.'));
            return panel;
        }
        const scanned = document.createElement('p');
        scanned.className = 'facets-note';
        scanned.textContent = this.facets.truncated
            ? `${this.facets.totalScanned.toLocaleString()}+ scanned — counts cover the most recent matches.`
            : `${this.facets.totalScanned.toLocaleString()} articles match your text.`;
        panel.appendChild(scanned);
        for (const dimension of this.facets.dimensions) {
            panel.appendChild(this.facetSection(dimension.key, dimension.label, dimension.values));
        }
        return panel;
    }

    private note(text: string): HTMLParagraphElement {
        const node = document.createElement('p');
        node.className = 'facets-note';
        node.textContent = text;
        return node;
    }

    private facetSection(
        dimKey: string,
        label: string,
        values: Array<{ value: string; label: string; count: number }>,
    ): HTMLElement {
        const section = document.createElement('section');
        section.className = 'facet-section';
        const heading = document.createElement('h4');
        heading.textContent = label;
        section.appendChild(heading);
        if (values.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'facet-empty';
            empty.textContent = 'None in this result set.';
            section.appendChild(empty);
            return section;
        }
        for (const value of values) section.appendChild(this.facetButton(dimKey, value));
        return section;
    }

    private facetButton(dimKey: string, value: { value: string; label: string; count: number }): HTMLButtonElement {
        const dimension = dimKey as keyof FacetSelection;
        const selected = this.selection[dimension]?.value === value.value;
        const button = document.createElement('button');
        button.className = selected ? 'facet-value selected' : 'facet-value';
        button.type = 'button';
        button.setAttribute('aria-pressed', String(selected));
        button.textContent = `${value.label} (${value.count})`;
        button.addEventListener('click', () => {
            const choice: FacetChoice = { value: value.value, label: value.label };
            void this.applySelection(toggleFacetChoice(this.selection, dimension, choice));
        });
        return button;
    }

    private resultsSection(): HTMLElement {
        const section = document.createElement('section');
        section.className = 'results';
        section.setAttribute('aria-label', 'Results');
        if (this.loading && this.results.length === 0) {
            section.appendChild(this.note('Loading…'));
            return section;
        }
        if (this.results.length === 0) {
            section.appendChild(this.note('No articles match. Loosen the text or clear a facet.'));
            return section;
        }
        const list = document.createElement('ul');
        list.className = 'results-list';
        for (const article of this.results) list.appendChild(this.resultRow(article));
        section.appendChild(list);
        return section;
    }

    private resultRow(article: Article): HTMLLIElement {
        const li = document.createElement('li');
        li.className = 'result-row';
        const open = document.createElement('button');
        open.className = 'result-title';
        open.type = 'button';
        open.textContent = article.title;
        open.addEventListener('click', () => void this.open(article.id));
        li.appendChild(open);
        const meta = document.createElement('span');
        meta.className = 'result-meta';
        meta.textContent = `${domainOf(article.link)} · ${formatDate(article.published)}`;
        li.appendChild(meta);
        if (article.summary) {
            const summary = document.createElement('p');
            summary.className = 'result-summary';
            summary.textContent = article.summary;
            li.appendChild(summary);
        }
        return li;
    }
}

customElements.define('explorer-view', ExplorerView);
