import { fetchLibrary, type LibraryData } from '../../packages/data/query';
import { articleDetailApi, highlightsApi } from '../../services/api';
import { downloadBlob } from '../../services/discover/citation';
import { notesToMarkdown } from '../../services/highlights/highlights-export';
import { formatDate } from '../../packages/util/dates';
import type { HighlightNoteEntry } from '../../packages/core/types';
import styles from './notes-view.css?inline';

/**
 * C5 notes view: every highlight and margin note the reader saved, grouped
 * by article, filterable by folder, exportable as portable markdown.
 * Clicking a row reopens the source article at the passage.
 */
export class NotesView extends HTMLElement {
    private notes: HighlightNoteEntry[] = [];
    private library: LibraryData | null = null;
    private folderFilter = '';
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
        const [notes, library] = await Promise.all([
            highlightsApi.notes().catch(() => [] as HighlightNoteEntry[]),
            fetchLibrary().catch(() => null),
        ]);
        if (!this.isConnected) return;
        this.notes = notes;
        this.library = library;
        this.loading = false;
        this.paint();
    }

    private filteredNotes(): HighlightNoteEntry[] {
        if (!this.folderFilter || !this.library) return this.notes;
        const feedIds = new Set(
            this.library.feeds.filter((feed) => feed.folderIds.includes(this.folderFilter)).map((feed) => feed.id),
        );
        return this.notes.filter((note) => feedIds.has(note.feedId));
    }

    private exportMarkdown() {
        downloadBlob(new Blob([notesToMarkdown(this.filteredNotes())], { type: 'text/markdown' }), 'times-up-notes.md');
    }

    private async openEntry(entry: HighlightNoteEntry) {
        try {
            const article = await articleDetailApi.byId(entry.articleId);
            if (!this.isConnected) return;
            this.dispatchEvent(
                new CustomEvent('open-article', {
                    detail: { article, index: 0, items: [article] },
                    bubbles: true,
                    composed: true,
                }),
            );
        } catch {
            // The source article may have been removed since the highlight was saved.
        }
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        this.root.appendChild(this.buildToolbar());
        const body = document.createElement('div');
        body.className = 'body';
        body.tabIndex = 0;
        if (this.loading) {
            body.appendChild(this.empty('Loading…'));
        } else if (!this.filteredNotes().length) {
            body.appendChild(this.empty('No highlights yet. Select text in an article and pick a color.'));
        } else {
            for (const entry of this.filteredNotes()) body.appendChild(this.row(entry));
        }
        this.root.appendChild(body);
    }

    private buildToolbar(): HTMLDivElement {
        const toolbar = document.createElement('div');
        toolbar.className = 'toolbar';
        const heading = document.createElement('h2');
        heading.textContent = 'Notes';
        toolbar.appendChild(heading);
        toolbar.appendChild(this.folderSelect());
        const exportButton = document.createElement('button');
        exportButton.className = 'btn';
        exportButton.textContent = 'Export markdown';
        exportButton.disabled = this.loading || !this.filteredNotes().length;
        exportButton.addEventListener('click', () => this.exportMarkdown());
        toolbar.appendChild(exportButton);
        return toolbar;
    }

    private folderSelect(): HTMLSelectElement {
        const select = document.createElement('select');
        select.setAttribute('aria-label', 'Filter notes by folder');
        const allOption = document.createElement('option');
        allOption.value = '';
        allOption.textContent = 'All folders';
        select.appendChild(allOption);
        for (const folder of this.library?.folders ?? []) {
            const option = document.createElement('option');
            option.value = folder.id;
            option.textContent = folder.title;
            select.appendChild(option);
        }
        select.value = this.folderFilter;
        select.addEventListener('change', () => {
            this.folderFilter = select.value;
            this.paint();
        });
        return select;
    }

    private row(entry: HighlightNoteEntry): HTMLElement {
        const row = document.createElement('div');
        row.className = 'note-row';
        const open = document.createElement('button');
        open.className = 'note-open';
        open.type = 'button';
        open.addEventListener('click', () => void this.openEntry(entry));
        const title = document.createElement('span');
        title.className = 'note-title';
        title.textContent = entry.articleTitle;
        const quote = document.createElement('blockquote');
        quote.className = 'note-quote';
        quote.textContent = entry.quote;
        const meta = document.createElement('span');
        meta.className = 'note-meta';
        meta.textContent = `${entry.feedTitle ?? 'Unknown feed'} · ${formatDate(entry.publishedAt)}`;
        open.append(title, quote, meta);
        const side = document.createElement('div');
        side.className = 'note-side';
        const dot = document.createElement('span');
        dot.className = `hl-dot hl-${entry.color}`;
        dot.title = entry.color;
        const noteText = document.createElement('span');
        noteText.className = entry.note ? 'note-text' : 'note-text muted';
        noteText.textContent = entry.note ?? 'No note';
        side.append(dot, noteText);
        row.append(open, side);
        return row;
    }

    private empty(text: string): HTMLDivElement {
        const node = document.createElement('div');
        node.className = 'empty';
        node.textContent = text;
        return node;
    }
}

customElements.define('notes-view', NotesView);

declare global {
    interface HTMLElementTagNameMap {
        'notes-view': NotesView;
    }
}
