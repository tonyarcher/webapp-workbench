import { getAllArticles } from '../../db/db-query';
import { extractTerms, findDefinitions, termContext, type GlossaryHit } from '../../services/discover/glossary';
import {
    deleteGlossaryEntry,
    groupGlossaryByFolder,
    loadGlossaryEntries,
    type GlossaryEntry,
} from '../../services/discover/glossary-store';
import type { Article } from '../../packages/core/types';
import styles from './glossary-view.css?inline';

/**
 * Spike: the glossary view as a vanilla custom element. No Lit, no `html`
 * tagged templates anywhere in this file — DOM is built with
 * document.createElement / textContent / addEventListener only.
 * Not wired into the app; the Lit <glossary-view> stays live.
 */
export class GlossaryView extends HTMLElement {
    private filter = '';
    private terms: Array<{ term: string; count: number; context: string }> = [];
    private readArticles: Article[] = [];
    private savedEntries: GlossaryEntry[] = [];
    private expandedTerm: string | null = null;
    private expandedHits: GlossaryHit[] = [];
    private loading = true;
    private root: HTMLDivElement | null = null;

    connectedCallback() {
        const style = document.createElement('style');
        style.textContent = styles;
        this.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'view';
        this.appendChild(this.root);
        void this.load();
    }

    private async load() {
        this.loading = true;
        this.paint();
        try {
            const articles = await getAllArticles();
            const read = articles.filter((a) => a.read === 1);
            this.readArticles = read;
            this.savedEntries = loadGlossaryEntries();
            const counts = new Map<string, number>();
            for (const a of read) {
                for (const t of extractTerms(a.content ?? a.summary ?? '')) {
                    counts.set(t, (counts.get(t) ?? 0) + 1);
                }
            }
            this.terms = [...counts.entries()]
                .map(([term, count]) => ({ term, count, context: termContext(read, term) }))
                .sort((a, b) => b.count - a.count);
        } catch {
            this.terms = [];
        }
        this.loading = false;
        this.paint();
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        this.root.appendChild(this.toolbar());
        const body = document.createElement('div');
        body.className = 'body';
        body.tabIndex = 0;
        body.setAttribute('data-setting', 'glossary');
        body.appendChild(this.filterInput());
        body.appendChild(this.savedSection());
        if (this.loading) {
            body.appendChild(this.empty('Loading…'));
        } else if (this.filtered().length === 0) {
            body.appendChild(this.empty('No terms yet. Read some articles first.'));
        } else {
            const list = document.createElement('ul');
            list.className = 'list';
            for (const t of this.filtered()) list.appendChild(this.row(t));
            body.appendChild(list);
        }
        this.root.appendChild(body);
    }

    private toolbar() {
        const bar = document.createElement('div');
        bar.className = 'toolbar';
        const h = document.createElement('h2');
        h.textContent = 'Glossary';
        const meta = document.createElement('span');
        meta.className = 'meta';
        meta.textContent = `${this.terms.length} terms`;
        bar.appendChild(h);
        bar.appendChild(meta);
        return bar;
    }

    private filterInput() {
        const input = document.createElement('input');
        input.setAttribute('data-setting', 'glossary-search');
        input.className = 'search';
        input.type = 'search';
        input.placeholder = 'Filter terms';
        input.value = this.filter;
        input.addEventListener('input', () => {
            this.filter = input.value;
            this.paint();
        });
        return input;
    }

    private row(t: { term: string; count: number; context: string }) {
        const li = document.createElement('li');
        li.className = 'row';
        const term = document.createElement('button');
        term.className = 'term term-btn';
        term.type = 'button';
        term.textContent = t.term;
        term.setAttribute('aria-expanded', String(this.expandedTerm === t.term));
        term.addEventListener('click', () => this.toggleDefinitions(t.term));
        const count = document.createElement('span');
        count.className = 'count';
        count.textContent = `${t.count}×`;
        li.appendChild(term);
        li.appendChild(count);
        if (this.expandedTerm === t.term) li.appendChild(this.definitionsList());
        if (t.context) {
            const ctx = document.createElement('span');
            ctx.className = 'ctx';
            ctx.textContent = t.context;
            li.appendChild(ctx);
        }
        return li;
    }

    private empty(text: string) {
        const div = document.createElement('div');
        div.className = 'empty';
        div.textContent = text;
        return div;
    }

    private toggleDefinitions(term: string): void {
        if (this.expandedTerm === term) {
            this.expandedTerm = null;
            this.expandedHits = [];
        } else {
            this.expandedTerm = term;
            this.expandedHits = findDefinitions(term, this.readArticles);
        }
        this.paint();
    }

    private definitionsList(): HTMLElement {
        const wrap = document.createElement('div');
        wrap.className = 'term-defs';
        if (this.expandedHits.length === 0) {
            wrap.textContent = 'No definitions in your read articles yet.';
            return wrap;
        }
        for (const hit of this.expandedHits) {
            const line = document.createElement('span');
            line.className = 'term-def';
            line.textContent = hit.text;
            wrap.appendChild(line);
        }
        return wrap;
    }

    private savedSection(): HTMLElement {
        const section = document.createElement('section');
        section.className = 'saved-glossary';
        const heading = document.createElement('h3');
        heading.textContent = 'Saved for this desk';
        section.appendChild(heading);
        if (this.savedEntries.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'meta';
            empty.textContent = 'Nothing saved yet. Explain a term while reading, then save it here.';
            section.appendChild(empty);
            return section;
        }
        for (const group of groupGlossaryByFolder(this.savedEntries)) section.appendChild(this.savedGroup(group));
        return section;
    }

    private savedGroup(group: { folderTitle: string | null; entries: GlossaryEntry[] }): HTMLElement {
        const section = document.createElement('section');
        section.className = 'saved-folder';
        const heading = document.createElement('h4');
        heading.textContent = group.folderTitle ?? 'Ungrouped';
        section.appendChild(heading);
        for (const entry of group.entries) section.appendChild(this.savedRow(entry));
        return section;
    }

    private savedRow(entry: GlossaryEntry): HTMLDivElement {
        const row = document.createElement('div');
        row.className = 'saved-entry';
        const term = document.createElement('span');
        term.className = 'saved-term';
        term.textContent = entry.term;
        const text = document.createElement('span');
        text.className = 'saved-text';
        text.textContent = entry.text;
        const remove = document.createElement('button');
        remove.className = 'btn danger';
        remove.type = 'button';
        remove.textContent = 'Delete';
        remove.setAttribute('aria-label', `Delete ${entry.term} from glossary`);
        remove.addEventListener('click', () => {
            this.savedEntries = deleteGlossaryEntry(entry.id);
            this.paint();
        });
        row.append(term, text, remove);
        return row;
    }

    private filtered() {
        const q = this.filter.trim().toLowerCase();
        if (!q) return this.terms;
        return this.terms.filter((t) => t.term.toLowerCase().includes(q));
    }
}

customElements.define('glossary-view', GlossaryView);
