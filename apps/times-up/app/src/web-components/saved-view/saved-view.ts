import { fetchSavedArticlesList } from '../../packages/data/query';
import { loadPackManifest, packProgress, packStatusLine, type PackManifest } from '../../services/storage/offline-pack';
import { clearOfflinePack, runOfflinePack } from '../../services/storage/offline-pack-run';
import { removeSavedSnapshot, unsaveForLater } from '../../packages/data/mutations-saved';
import { domainOf } from '../../services/url';
import { formatDate } from '../../packages/util/dates';
import { savedSnapshotToArticle } from '../../services/syncing/saved-queue';
import type { Article, SavedArticleSnapshot } from '../../packages/core/types';
import styles from './saved-view.css?inline';
import { savedApi } from '../../services/api';

const MIB_BYTES = 1024;
const DECIMAL_MB_BYTES = 1_000_000;
const ITEMS_PER_BATCH = 6;

export class SavedView extends HTMLElement {
    private items: SavedArticleSnapshot[] = [];
    private storageEstimate: { usage: number; quota: number } | null = null;
    private pack: PackManifest | null = null;
    private packing = false;
    private packCancelled = false;
    private root: HTMLDivElement | null = null;

    connectedCallback() {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'view';
        shadow.appendChild(this.root);
        this.pack = loadPackManifest();
        void this.load();
        void this.refreshStorage();
    }

    private async load() {
        try {
            this.items = await fetchSavedArticlesList();
        } catch {
            this.items = [];
        }
        this.paint();
    }

    private async refreshStorage() {
        if (!navigator.storage?.estimate) return;
        const est = await navigator.storage.estimate();
        this.storageEstimate = { usage: est.usage ?? 0, quota: est.quota ?? 0 };
        this.paint();
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        const toolbar = document.createElement('div');
        toolbar.className = 'toolbar';
        const h = document.createElement('h2');
        h.textContent = 'Saved for later';
        const meta = document.createElement('span');
        meta.className = 'meta';
        meta.textContent = `${this.items.length} item${this.items.length === 1 ? '' : 's'}`;
        toolbar.appendChild(h);
        toolbar.appendChild(meta);
        if (this.storageEstimate) {
            const storage = document.createElement('span');
            storage.className = 'storage';
            storage.textContent = this.storageLine();
            toolbar.appendChild(storage);
        }
        const exportBtn = document.createElement('button');
        exportBtn.className = 'btn';
        exportBtn.textContent = 'Export to markdown';
        exportBtn.addEventListener('click', () => void this.exportNotes().catch(() => undefined));
        toolbar.appendChild(exportBtn);
        const vaultBtn = document.createElement('button');
        vaultBtn.className = 'btn';
        vaultBtn.textContent = 'Export vault (.zip)';
        vaultBtn.addEventListener('click', () => void this.exportVault().catch(() => undefined));
        toolbar.appendChild(vaultBtn);
        toolbar.appendChild(this.packButton());
        if (this.packing) {
            const pauseBtn = document.createElement('button');
            pauseBtn.className = 'btn';
            pauseBtn.textContent = 'Pause pack';
            pauseBtn.addEventListener('click', () => this.pausePack());
            toolbar.appendChild(pauseBtn);
        } else if (this.packHasContent()) {
            const clearBtn = document.createElement('button');
            clearBtn.className = 'btn danger';
            clearBtn.textContent = 'Clear pack';
            clearBtn.addEventListener('click', () => void this.clearPack());
            toolbar.appendChild(clearBtn);
        }
        this.root.appendChild(toolbar);
        this.root.appendChild(this.packSection());
        const body = document.createElement('div');
        body.className = 'body';
        body.tabIndex = 0;
        if (!this.items.length) {
            const empty = document.createElement('div');
            empty.className = 'empty';
            empty.textContent = 'No saved articles yet. Use “Save for later” while reading an article.';
            body.appendChild(empty);
        } else {
            const ul = document.createElement('ul');
            ul.className = 'list';
            for (const s of this.items) {
                const article = savedSnapshotToArticle(s);
                const li = document.createElement('li');
                li.className = 'row';
                const open = document.createElement('button');
                open.className = 'open';
                open.addEventListener('click', () => this.open(s));
                const title = document.createElement('span');
                title.className = 'title';
                title.textContent = s.title;
                open.appendChild(title);
                const metaLine = document.createElement('span');
                metaLine.className = 'meta-line';
                if (s.feedTitle) {
                    const ft = document.createElement('span');
                    ft.textContent = s.feedTitle;
                    metaLine.appendChild(ft);
                } else {
                    const sa = document.createElement('span');
                    sa.textContent = 'Saved article';
                    metaLine.appendChild(sa);
                }
                if (s.link) {
                    const dom = document.createElement('span');
                    dom.textContent = domainOf(s.link);
                    metaLine.appendChild(dom);
                }
                const date = document.createElement('span');
                date.textContent = formatDate(article.published);
                metaLine.appendChild(date);
                open.appendChild(metaLine);
                if (s.summary) {
                    const summary = document.createElement('span');
                    summary.className = 'summary';
                    summary.textContent = s.summary;
                    open.appendChild(summary);
                }
                li.appendChild(open);
                const remove = document.createElement('button');
                remove.className = 'btn danger';
                remove.textContent = 'Remove';
                remove.addEventListener('click', () => this.removeSaved(s));
                li.appendChild(remove);
                ul.appendChild(li);
            }
            body.appendChild(ul);
        }
        this.root.appendChild(body);
    }

    private storageLine(): string {
        const used = this.storageEstimate ? this.storageEstimate.usage / MIB_BYTES / MIB_BYTES : 0;
        const packed = this.packBytes() / MIB_BYTES / MIB_BYTES;
        return `${used.toFixed(1)} MB used · pack ${packed.toFixed(1)} MB`;
    }

    private packBytes(): number {
        if (!this.pack) return 0;
        return Object.values(this.pack.items).reduce(
            (sum, entry) => sum + Math.max(0, entry.bytes) + Math.max(0, entry.imageBytes),
            0,
        );
    }

    private packHasContent(): boolean {
        return this.pack !== null && Object.keys(this.pack.items).length > 0;
    }

    private packButton(): HTMLButtonElement {
        const btn = document.createElement('button');
        btn.className = 'btn';
        const unfinished = this.pack !== null && this.pack.done < this.pack.total;
        btn.textContent = unfinished ? 'Resume pack' : 'Download offline pack';
        btn.addEventListener('click', () => void this.startPack());
        return btn;
    }

    private async startPack(): Promise<void> {
        if (this.packing) return;
        this.packing = true;
        this.packCancelled = false;
        this.paint();
        try {
            this.pack = await runOfflinePack(this.items, {
                isCancelled: () => this.packCancelled || !this.isConnected,
                onProgress: (manifest) => {
                    this.pack = manifest;
                    this.refreshPackSection();
                },
            });
        } catch {
            this.pack = loadPackManifest();
        }
        this.packing = false;
        this.packCancelled = false;
        void this.refreshStorage();
        this.paint();
    }

    private pausePack(): void {
        this.packCancelled = true;
    }

    private async clearPack(): Promise<void> {
        this.packCancelled = true;
        try {
            await clearOfflinePack();
        } catch {
            // Cache API unavailable; dropping the manifest still resets the view.
        }
        this.pack = null;
        void this.refreshStorage();
        this.paint();
    }

    private packSection(): HTMLElement {
        const section = document.createElement('div');
        section.className = 'pack';
        const manifest = this.pack;
        if (!manifest || (manifest.total === 0 && !this.packing)) return section;
        const line = document.createElement('p');
        line.className = 'pack-status';
        line.textContent = this.packing
            ? `Packing… ${packStatusLine(manifest.done, manifest.total, manifest.failed.length)}`
            : packStatusLine(manifest.done, manifest.total, manifest.failed.length);
        section.appendChild(line);
        const bar = document.createElement('progress');
        bar.max = 1;
        bar.value = packProgress(manifest.done, manifest.total);
        section.appendChild(bar);
        const cap = document.createElement('p');
        cap.className = 'pack-cap';
        cap.textContent = `Evicts oldest-packed first past ${(manifest.capBytes / DECIMAL_MB_BYTES).toFixed(0)} MB.`;
        section.appendChild(cap);
        return section;
    }

    private refreshPackSection(): void {
        if (!this.root) return;
        const current = this.root.querySelector('.pack');
        if (!current) {
            this.paint();
            return;
        }
        const fresh = this.packSection();
        current.replaceWith(fresh);
    }

    private open(s: SavedArticleSnapshot) {
        const article = savedSnapshotToArticle(s);
        this.dispatchEvent(
            new CustomEvent('open-article', {
                detail: { article, index: 0, items: [article] },
                bubbles: true,
                composed: true,
            }),
        );
    }

    private removeSaved(s: SavedArticleSnapshot) {
        const done = s.articleId ? unsaveForLater(s.articleId) : removeSavedSnapshot(s.id);
        void done.then((ok) => {
            if (ok) void this.load();
        });
    }

    private async exportNotes() {
        const articles = await this.collectExportArticles();
        const m = await import('../../services/export/notes-export');
        m.downloadNotesExport(articles, 'obsidian');
    }

    private async exportVault() {
        const articles = await this.collectExportArticles();
        const m = await import('../../services/export/notes-export');
        m.downloadNotesArchive(articles, 'obsidian');
    }

    private async collectExportArticles(): Promise<Article[]> {
        const items = this.items;
        const articles: Article[] = [];
        for (let i = 0; i < items.length; i += ITEMS_PER_BATCH) {
            const batch = await Promise.all(
                items.slice(i, i + ITEMS_PER_BATCH).map(async (s) => {
                    const article = savedSnapshotToArticle(s);
                    if (!article.content && article.snapshotSource?.kind === 'saved') {
                        try {
                            const content = await savedApi.content(article.snapshotSource.articleId);
                            if (content) return { ...article, content };
                        } catch {
                            // Offline or removed rows still export their metadata.
                        }
                    }
                    return article;
                }),
            );
            articles.push(...batch);
        }
        return articles;
    }
}

customElements.define('saved-view', SavedView);
