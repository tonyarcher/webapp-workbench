import { ClipElement } from '../element';
import { element as make } from '../dom';
import type { ParseResult, SavedSession, ClipLink } from '../../types';
import { clearSession, loadSession, saveProgress, saveSession, saveSessionItems } from '../../services/session-store';
import '../import-view/import-view';
import '../watch-view/watch-view';
import 'gateway-umbrella';
import type { ImportView } from '../import-view/import-view';
import type { WatchView } from '../watch-view/watch-view';
import styles from './app-shell.css?inline';

export class AppShell extends ClipElement {
    static override styles = styles;

    private _result: ParseResult | null = null;
    private _startIndex = 0;
    private _startMaxSeen = 0;

    private rendered = false;
    private main!: HTMLElement;
    private importView!: ImportView;
    private watchView!: WatchView;
    private currentChild: ImportView | WatchView | null = null;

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
        this._startMaxSeen = 0;
        this.persistList(0, 0);
    };

    private readonly onNewList = (): void => {
        this.result = null;
        this._startIndex = 0;
        this._startMaxSeen = 0;
        // The import view is reused across screens; drop the previous parse so
        // "Start watching" cannot re-import the list the user just discarded.
        this.importView.text = '';
        this.importView.result = null;
        clearSession();
    };

    private readonly onProgress = (event: Event): void => {
        const detail = (event as CustomEvent<{ index: number; maxSeen: number }>).detail;
        saveProgress(detail.index, detail.maxSeen);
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
        const header = make('header', 'launcher-bar');
        const appsButton = document.createElement('wb-apps-button');
        appsButton.setAttribute('current-app', 'clipstack');
        header.append(appsButton);
        this.main = make('main');
        this.importView = document.createElement('cs-import-view') as ImportView;
        this.importView.addEventListener('import-parsed', this.onImportParsed);
        this.watchView = document.createElement('cs-watch-view') as WatchView;
        this.watchView.addEventListener('new-list', this.onNewList);
        this.watchView.addEventListener('progress', this.onProgress);
        this.watchView.addEventListener('reverse', this.onReverse);
        this.watchView.addEventListener('links-enriched', this.onLinksEnriched);
        this.setContent(header, this.main);
    }

    private sync(): void {
        const result = this._result;
        const watching = !!result && result.items.length > 0;
        const child: ImportView | WatchView = watching ? this.watchView : this.importView;
        if (this.currentChild !== child) {
            if (this.currentChild === this.watchView) this.watchView.suppressTeardownSave = true;
            else this.watchView.suppressTeardownSave = false;
            this.main.replaceChildren(child);
            this.currentChild = child;
        }
        if (!watching || !result) return;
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
