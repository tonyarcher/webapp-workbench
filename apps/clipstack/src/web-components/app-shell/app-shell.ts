import { ClipElement } from '../element';
import { element as make } from '../dom';
import type { ParseResult, SavedSession, ClipLink } from '../../types';
import {
    clearSession,
    loadAutoAdvance,
    loadSession,
    saveProgress,
    saveSession,
    saveSessionItems,
} from '../../services/session-store';
import '../import-view/import-view';
import '../grid-view/grid-view';
import '../watch-view/watch-view';
import type { ImportView } from '../import-view/import-view';
import type { GridView } from '../grid-view/grid-view';
import type { WatchView } from '../watch-view/watch-view';
import styles from './app-shell.css?inline';

export class AppShell extends ClipElement {
    static override styles = styles;

    private _result: ParseResult | null = null;
    private _startIndex = 0;
    private _startMaxSeen = 0;
    private _activeIndex = 0;
    private _autoAdvance = loadAutoAdvance();

    private rendered = false;
    private main!: HTMLElement;
    private importView!: ImportView;
    private gridView!: GridView;
    private watchView!: WatchView;
    private currentChild: ImportView | GridView | WatchView | null = null;
    private mode: 'grid' | 'watch' = 'grid';

    get result(): ParseResult | null {
        return this._result;
    }
    set result(next: ParseResult | null) {
        if (this._result === next) return;
        const old = this._result;
        this._result = next;
        this.invalidate('result', old);
    }

    override connectedCallback(): void {
        super.connectedCallback();
        const saved = loadSession();
        if (saved) this.applySession(saved);
    }

    private applySession(saved: SavedSession): void {
        this.result = { items: saved.items, skipped: saved.skipped };
        this._startIndex = Math.min(saved.activeIndex, saved.items.length - 1);
        this._activeIndex = this._startIndex;
        this._startMaxSeen = Math.min(Math.max(saved.maxSeen, this._startIndex), saved.items.length - 1);
    }

    private persistList(activeIndex: number, maxSeen: number): void {
        const result = this._result;
        if (!result || result.items.length === 0) return;
        saveSession({
            version: 1,
            items: result.items,
            skipped: result.skipped,
            activeIndex,
            maxSeen,
        });
    }

    private readonly onImportParsed = (event: Event): void => {
        this.result = (event as CustomEvent<ParseResult>).detail;
        this._startIndex = 0;
        this._activeIndex = 0;
        this._startMaxSeen = 0;
        this.mode = 'grid';
        this.persistList(0, 0);
    };

    private readonly onNewList = (): void => {
        this.result = null;
        this._startIndex = 0;
        this._activeIndex = 0;
        this._startMaxSeen = 0;
        this.mode = 'grid';
        // The import view is reused across screens; drop the previous parse so
        // "Start watching" cannot re-import the list the user just discarded.
        this.importView.text = '';
        this.importView.result = null;
        clearSession();
    };

    private readonly onProgress = (event: Event): void => {
        const detail = (event as CustomEvent<{ index: number; maxSeen: number }>).detail;
        this._activeIndex = detail.index;
        this._startMaxSeen = Math.max(this._startMaxSeen, detail.maxSeen);
        this.gridView.activeIndex = detail.index;
        this.gridView.maxSeen = this._startMaxSeen;
        saveProgress(detail.index, detail.maxSeen);
    };

    private readonly onAutoAdvanceChange = (event: Event): void => {
        this._autoAdvance = (event as CustomEvent<{ enabled: boolean }>).detail.enabled;
    };

    private readonly onOpenClip = (event: Event): void => {
        const index = (event as CustomEvent<{ index: number }>).detail.index;
        this._activeIndex = index;
        this._startIndex = index;
        this.mode = 'watch';
        this.watchView.startIndex = index;
        this.watchView.startMaxSeen = Math.max(this._startMaxSeen, index);
        this.sync();
    };

    private readonly onGridHighlight = (event: Event): void => {
        const index = (event as CustomEvent<{ index: number }>).detail.index;
        this._activeIndex = index;
        this._startIndex = index;
        saveProgress(index, Math.max(this._startMaxSeen, index));
    };

    private readonly onBackToGrid = (): void => {
        this.mode = 'grid';
        this.sync();
        this.gridView.revealActive();
    };

    private readonly onVisibleRange = (event: Event): void => {
        if (this.mode !== 'grid') return;
        const detail = (event as CustomEvent<{ start: number; end: number; max: number }>).detail;
        this.watchView.resolveGridRange(detail.start, detail.end, detail.max);
    };

    /** Reverse the stack and start from the other end. Reversing is its own inverse. */
    private readonly onReverse = (): void => {
        const result = this._result;
        if (!result || result.items.length < 2) return;
        this.result = { items: [...result.items].reverse(), skipped: result.skipped };
        this._startIndex = 0;
        this._startMaxSeen = 0;
        this.persistList(0, 0);
    };

    /** Persist oEmbed author/title without replacing the items reference
     *  (that would remount the watch view and abort in-flight probes). */
    private readonly onLinksEnriched = (event: Event): void => {
        const items = (event as CustomEvent<{ items: ClipLink[] }>).detail.items;
        if (items.length === 0) return;
        saveSessionItems(items);
    };

    protected override render(): void {
        if (!this.rendered) {
            this.build();
            this.rendered = true;
        }
        this.sync();
    }

    private build(): void {
        this.main = make('main');
        this.importView = document.createElement('cs-import-view') as ImportView;
        this.importView.addEventListener('import-parsed', this.onImportParsed);
        this.gridView = document.createElement('cs-grid-view') as GridView;
        this.gridView.addEventListener('open-clip', this.onOpenClip);
        this.gridView.addEventListener('grid-highlight', this.onGridHighlight);
        this.gridView.addEventListener('new-list', this.onNewList);
        this.gridView.addEventListener('reverse', this.onReverse);
        this.gridView.addEventListener('auto-advance-change', this.onAutoAdvanceChange);
        this.gridView.addEventListener('visible-range', this.onVisibleRange);
        this.watchView = document.createElement('cs-watch-view') as WatchView;
        this.watchView.addEventListener('back-to-grid', this.onBackToGrid);
        this.watchView.addEventListener('auto-advance-change', this.onAutoAdvanceChange);
        this.watchView.addEventListener('new-list', this.onNewList);
        this.watchView.addEventListener('progress', this.onProgress);
        this.watchView.addEventListener('reverse', this.onReverse);
        this.watchView.addEventListener('links-enriched', this.onLinksEnriched);
        this.setContent(this.main);
    }

    private sync(): void {
        const result = this._result;
        const watching = !!result && result.items.length > 0;
        const child: ImportView | GridView | WatchView = !watching
            ? this.importView
            : this.mode === 'watch'
              ? this.watchView
              : this.gridView;
        if (this.currentChild !== child) {
            if (this.currentChild === this.watchView && child !== this.watchView) {
                this.watchView.suppressTeardownSave = true;
            } else if (child === this.watchView) {
                this.watchView.suppressTeardownSave = false;
            }
            this.main.replaceChildren(child);
            this.currentChild = child;
        }
        if (!watching || !result) return;
        this.gridView.items = result.items;
        this.gridView.skippedCount = result.skipped.length;
        this.gridView.activeIndex = this._activeIndex;
        this.gridView.maxSeen = this._startMaxSeen;
        this.gridView.autoAdvance = this._autoAdvance;
        this.watchView.items = result.items;
        this.watchView.skippedCount = result.skipped.length;
        this.watchView.startIndex = this._startIndex;
        this.watchView.startMaxSeen = this._startMaxSeen;
    }
}

customElements.define('cs-app-shell', AppShell);

declare global {
    interface HTMLElementTagNameMap {
        'cs-app-shell': AppShell;
    }
}
