import { safeHttpUrl } from '../../services/feeds/parser';
import type { BoardEntry } from '../../packages/core/types';
import styles from './shared-board-view.css?inline';
import { boardsApi } from '../../services/api';

/** Public board rendering: anyone holding the link can read; no auth needed. */
export class SharedBoardView extends HTMLElement {
    private token = '';
    private boardTitle = '';
    private entries: BoardEntry[] = [];
    private error = '';
    private root: HTMLDivElement | null = null;

    get shareToken(): string {
        return this.token;
    }

    set shareToken(value: string) {
        if (this.token === value) return;
        this.token = value;
        if (this.isConnected) void this.load();
    }

    connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        const attr = this.getAttribute('token') ?? '';
        if (attr) this.token = attr;
        this.root = document.createElement('div');
        this.root.className = 'view';
        shadow.appendChild(this.root);
        void this.load();
    }

    private async load() {
        this.error = '';
        if (!this.token) {
            this.entries = [];
            this.paint();
            return;
        }
        try {
            const shared = await boardsApi.shared(this.token);
            if (!this.isConnected) return;
            this.boardTitle = shared.title;
            this.entries = shared.entries;
        } catch {
            if (!this.isConnected) return;
            this.error = 'This shared board link is invalid or was revoked.';
            this.entries = [];
        }
        this.paint();
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        const toolbar = document.createElement('div');
        toolbar.className = 'toolbar';
        const heading = document.createElement('h2');
        heading.textContent = this.boardTitle || 'Shared board';
        const meta = document.createElement('span');
        meta.className = 'meta';
        meta.textContent = `${this.entries.length} item${this.entries.length === 1 ? '' : 's'}`;
        toolbar.append(heading, meta);
        this.root.appendChild(toolbar);
        const body = document.createElement('div');
        body.className = 'body';
        body.tabIndex = 0;
        if (this.error) {
            const note = document.createElement('p');
            note.className = 'error';
            note.textContent = this.error;
            body.appendChild(note);
        } else if (!this.entries.length) {
            const empty = document.createElement('p');
            empty.className = 'empty';
            empty.textContent = 'This shared board has no entries.';
            body.appendChild(empty);
        } else {
            for (const entry of this.entries) body.appendChild(this.row(entry));
        }
        this.root.appendChild(body);
    }

    private row(entry: BoardEntry): HTMLElement {
        const row = document.createElement('article');
        row.className = 'row';
        const heading = document.createElement('h3');
        heading.textContent = entry.title;
        row.appendChild(heading);
        const metaLine = document.createElement('p');
        metaLine.className = 'meta';
        const bits = [entry.feedTitle, entry.author].filter((part) => part);
        if (bits.length > 0) metaLine.textContent = bits.join(' · ');
        if (metaLine.textContent) row.appendChild(metaLine);
        if (entry.summary) {
            const summary = document.createElement('p');
            summary.textContent = entry.summary;
            row.appendChild(summary);
        }
        if (entry.note) {
            const note = document.createElement('p');
            note.className = 'note';
            note.textContent = `Note: ${entry.note}`;
            row.appendChild(note);
        }
        const url = entry.link ? safeHttpUrl(entry.link) : undefined;
        if (url) {
            const open = document.createElement('a');
            open.href = url;
            open.target = '_blank';
            open.rel = 'noopener noreferrer';
            open.textContent = 'Open original';
            row.appendChild(open);
        }
        return row;
    }
}

customElements.define('shared-board-view', SharedBoardView);

declare global {
    interface HTMLElementTagNameMap {
        'shared-board-view': SharedBoardView;
    }
}
