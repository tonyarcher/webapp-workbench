import {
    fetchBoardEntries,
    fetchBoardEvidence,
    searchBoard,
    reorderBoardEntries,
    removeFromBoard,
    exportBoardOpml,
    revokeBoardShare,
    shareBoard,
} from '../../services/api';
import { recordUsage } from '../../services/usage';
import {
    removeBoardEvidencePin,
    reorderBoardEvidencePins,
    saveBoardEvidenceNote,
    saveBoardNote,
} from '../../mutations';
import { domainOf, formatDate } from '../../util';
import type { Article, BoardEntry, BoardEvidencePin } from '../../types';
import { buildEvidenceSection, evidenceExportLines } from './board-view-evidence';
import styles from './board-view.css?inline';

function toArticle(e: BoardEntry, boardId: string): Article {
    return {
        id: e.articleId,
        feedId: e.feedId ?? 'board',
        guid: e.articleId,
        title: e.title,
        link: e.link,
        author: e.author,
        summary: e.summary,
        content: e.content,
        published: e.published ?? e.addedAt,
        fetchedAt: e.addedAt,
        read: 0,
        starred: false,
        popularity: 0,
        hot: 0,
        snapshotSource: e.contentPending ? { kind: 'board', boardId, articleId: e.articleId } : undefined,
    };
}

export class BoardView extends HTMLElement {
    private boardId = '';
    private q = '';
    private draggingIndex = -1;
    private entries: BoardEntry[] = [];
    private pins: BoardEvidencePin[] = [];
    private draggingPinIndex = -1;
    private shareOpen = false;
    private shareToken: string | null = null;
    private shareMessage = '';
    private root: HTMLDivElement | null = null;

    connectedCallback() {
        recordUsage('board_opened');
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.boardId = this.getAttribute('board-id') ?? '';
        this.root = document.createElement('div');
        this.root.className = 'view';
        shadow.appendChild(this.root);
        void this.load();
    }

    private async load() {
        try {
            this.entries = await fetchBoardEntries(this.boardId);
        } catch {
            this.entries = [];
        }
        try {
            this.pins = await fetchBoardEvidence(this.boardId);
        } catch {
            this.pins = [];
        }
        this.paint();
    }

    private async runSearch() {
        const q = this.q.trim();
        if (!q) {
            await this.load();
            return;
        }
        try {
            this.entries = await searchBoard(this.boardId, q);
        } catch {
            // keep
        }
        this.paint();
    }

    private async onDrop(targetIndex: number) {
        const from = this.draggingIndex;
        if (from < 0 || from === targetIndex) {
            this.draggingIndex = -1;
            return;
        }
        const list = [...this.entries];
        const [moved] = list.splice(from, 1);
        if (moved) list.splice(targetIndex, 0, moved);
        this.draggingIndex = -1;
        await reorderBoardEntries(
            this.boardId,
            list.map((x) => x.articleId),
        );
        await this.load();
    }

    private async removeEntry(articleId: string) {
        await removeFromBoard(this.boardId, articleId);
        await this.load();
    }

    private async exportOpml() {
        const xml = await exportBoardOpml(this.boardId);
        const blob = new Blob([xml], { type: 'text/xml' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'board.opml';
        a.click();
        URL.revokeObjectURL(url);
    }

    private async exportCaseFile() {
        const items = this.entries;
        const lines: string[] = [];
        lines.push('# Board case file');
        lines.push('');
        lines.push(`Exported ${items.length} pinned article${items.length === 1 ? '' : 's'}.`);
        lines.push('');
        for (const e of items) {
            lines.push(`## ${e.title}`);
            lines.push('');
            if (e.feedTitle) lines.push(`*Source: ${e.feedTitle}*`);
            if (e.link) lines.push(`*Link: ${e.link}*`);
            lines.push('');
            if (e.note) {
                lines.push('**Note:**');
                lines.push(e.note);
                lines.push('');
            }
            if (e.summary) lines.push(e.summary);
            lines.push('');
            lines.push('---');
            lines.push('');
        }
        lines.push(...evidenceExportLines(this.pins));
        const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'case-file.md';
        a.click();
        URL.revokeObjectURL(url);
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        const toolbar = document.createElement('div');
        toolbar.className = 'toolbar';
        const h = document.createElement('h2');
        h.textContent = 'Board';
        const meta = document.createElement('span');
        meta.className = 'meta';
        meta.textContent = `${this.entries.length} item${this.entries.length === 1 ? '' : 's'}`;
        const search = document.createElement('input');
        search.className = 'search';
        search.type = 'search';
        search.placeholder = 'Search this board';
        search.value = this.q;
        search.addEventListener('input', (e) => {
            this.q = (e.target as HTMLInputElement).value;
        });
        search.addEventListener('keydown', (e) => {
            if ((e as KeyboardEvent).key === 'Enter') void this.runSearch();
        });
        const exportOpmlBtn = document.createElement('button');
        exportOpmlBtn.className = 'btn';
        exportOpmlBtn.textContent = 'Export OPML';
        exportOpmlBtn.addEventListener('click', () => void this.exportOpml());
        const exportCaseBtn = document.createElement('button');
        exportCaseBtn.className = 'btn';
        exportCaseBtn.textContent = 'Export case file';
        exportCaseBtn.addEventListener('click', () => void this.exportCaseFile());
        const shareBtn = document.createElement('button');
        shareBtn.className = 'btn';
        shareBtn.textContent = 'Share';
        shareBtn.addEventListener('click', () => {
            this.shareOpen = !this.shareOpen;
            this.paint();
        });
        toolbar.appendChild(h);
        toolbar.appendChild(meta);
        toolbar.appendChild(search);
        toolbar.appendChild(exportOpmlBtn);
        toolbar.appendChild(exportCaseBtn);
        toolbar.appendChild(shareBtn);
        this.root.appendChild(toolbar);
        this.root.appendChild(this.shareSection());
        const body = document.createElement('div');
        body.className = 'body';
        body.tabIndex = 0;
        if (!this.entries.length) {
            const empty = document.createElement('div');
            empty.className = 'empty';
            empty.textContent = 'No pinned articles yet. Use “Add to board” while reading.';
            body.appendChild(empty);
        } else {
            const ul = document.createElement('ul');
            ul.className = 'list';
            this.entries.forEach((e, i) => {
                const li = document.createElement('li');
                li.className = 'row';
                li.draggable = true;
                li.addEventListener('dragstart', () => {
                    this.draggingIndex = i;
                });
                li.addEventListener('dragover', (ev) => ev.preventDefault());
                li.addEventListener('drop', () => void this.onDrop(i));
                const open = document.createElement('button');
                open.className = 'open';
                open.addEventListener('click', () => this.open(e));
                const title = document.createElement('span');
                title.className = 'title';
                title.textContent = e.title;
                open.appendChild(title);
                const metaLine = document.createElement('span');
                metaLine.className = 'meta-line';
                if (e.feedTitle) {
                    const ft = document.createElement('span');
                    ft.textContent = e.feedTitle;
                    metaLine.appendChild(ft);
                }
                if (e.link) {
                    const dom = document.createElement('span');
                    dom.textContent = domainOf(e.link);
                    metaLine.appendChild(dom);
                }
                const date = document.createElement('span');
                date.textContent = formatDate(e.published ?? e.addedAt);
                metaLine.appendChild(date);
                open.appendChild(metaLine);
                if (e.summary) {
                    const summary = document.createElement('span');
                    summary.className = 'summary';
                    summary.textContent = e.summary;
                    open.appendChild(summary);
                }
                li.appendChild(open);
                const note = document.createElement('textarea');
                note.className = 'note';
                note.placeholder = 'Note';
                note.value = e.note;
                note.addEventListener('blur', () => void saveBoardNote(this.boardId, e.articleId, note.value));
                li.appendChild(note);
                const remove = document.createElement('button');
                remove.className = 'btn danger';
                remove.textContent = 'Remove';
                remove.addEventListener('click', () => void this.removeEntry(e.articleId));
                li.appendChild(remove);
                ul.appendChild(li);
            });
            body.appendChild(ul);
        }
        body.appendChild(
            buildEvidenceSection({
                pins: this.pins,
                onPinDragStart: this.onPinDragStart,
                onPinDrop: this.onPinDrop,
                onRemovePin: this.onRemovePin,
                onSavePinNote: this.onSavePinNote,
            }),
        );
        this.root.appendChild(body);
    }

    onPinDragStart = (index: number): void => {
        this.draggingPinIndex = index;
    };

    onPinDrop = async (index: number): Promise<void> => {
        const from = this.draggingPinIndex;
        if (from < 0 || from === index) {
            this.draggingPinIndex = -1;
            return;
        }
        const list = [...this.pins];
        const [moved] = list.splice(from, 1);
        if (moved) list.splice(index, 0, moved);
        this.draggingPinIndex = -1;
        await reorderBoardEvidencePins(
            this.boardId,
            list.map((x) => x.id),
        );
        await this.load();
    };

    onRemovePin = async (pin: BoardEvidencePin): Promise<void> => {
        await removeBoardEvidencePin(this.boardId, pin.id);
        await this.load();
    };

    onSavePinNote = (pin: BoardEvidencePin, note: string): void => {
        void saveBoardEvidenceNote(this.boardId, pin.id, note);
    };

    private shareUrl(token: string): string {
        const root = new URL(import.meta.env.BASE_URL, window.location.origin).toString();
        return `${root}#/s/${encodeURIComponent(token)}`;
    }

    private async createShareLink() {
        this.shareMessage = '';
        try {
            const shared = await shareBoard(this.boardId);
            this.shareToken = shared.token;
        } catch {
            this.shareMessage = 'Could not create a share link.';
        }
        this.paint();
    }

    private async copyShareLink() {
        if (!this.shareToken) return;
        try {
            await navigator.clipboard.writeText(this.shareUrl(this.shareToken));
            this.shareMessage = 'Link copied.';
        } catch {
            this.shareMessage = 'Copy failed. Long-press the link to copy it manually.';
        }
        this.paint();
    }

    private async revokeShare() {
        try {
            await revokeBoardShare(this.boardId);
        } catch {
            this.shareMessage = 'Could not revoke the share link.';
            this.paint();
            return;
        }
        this.shareToken = null;
        this.shareOpen = false;
        this.shareMessage = '';
        this.paint();
    }

    private shareSection(): HTMLElement {
        const section = document.createElement('div');
        section.className = 'share';
        if (!this.shareOpen) return section;
        if (!this.shareToken) {
            const create = document.createElement('button');
            create.className = 'btn';
            create.textContent = 'Create share link';
            create.addEventListener('click', () => void this.createShareLink());
            section.appendChild(create);
        } else {
            const input = document.createElement('input');
            input.className = 'share-link';
            input.readOnly = true;
            input.value = this.shareUrl(this.shareToken);
            input.setAttribute('aria-label', 'Share link');
            const copy = document.createElement('button');
            copy.className = 'btn';
            copy.textContent = 'Copy';
            copy.addEventListener('click', () => void this.copyShareLink());
            const revoke = document.createElement('button');
            revoke.className = 'btn danger';
            revoke.textContent = 'Revoke';
            revoke.addEventListener('click', () => void this.revokeShare());
            section.append(input, copy, revoke);
        }
        if (this.shareMessage) {
            const status = document.createElement('p');
            status.className = 'share-status';
            status.textContent = this.shareMessage;
            section.appendChild(status);
        }
        return section;
    }

    private open(e: BoardEntry) {
        const article = toArticle(e, this.boardId);
        this.dispatchEvent(
            new CustomEvent('open-article', {
                detail: { article, index: 0, items: [article] },
                bubbles: true,
                composed: true,
            }),
        );
    }
}

customElements.define('board-view', BoardView);
