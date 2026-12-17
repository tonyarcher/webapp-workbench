/**
 * wb-apps-button: the gateway apps launcher. A nine-dot dialpad button in
 * a rounded box in the host app's upper-right corner, like Google's apps
 * button, opening a panel of every other app from the rendered
 * /apps.json catalog.
 *
 * The panel search text and the pinned set persist to the signed-in
 * user's profile meta on user-api (see meta.ts). Hosts on another origin
 * than user-api set accessTokenProvider to their OAuth token getter; the
 * session cookie (SameSite=Lax) never rides cross-site. Signed-out users
 * still get the launcher, it just does not save.
 *
 * Attributes:
 * - identity-base: user-api base, default <origin>/user-api. Apps whose
 *   deploy injects an absolute identity base pass it here.
 * - current-app: catalog id of the host app. Hosts set this explicitly;
 *   without it the current tile is inferred from the URL path, which
 *   misfires on dev servers and root mounts.
 * - gateway-base: origin serving /apps.json and /favicon.svg, default
 *   the page origin. Asset-origin deploys pass the API origin here, or
 *   rely on the asset server carrying the same /apps.json location.
 */
import {
    appIconPaths,
    matchesFilter,
    parseGatewayCatalog,
    partitionApps,
    currentAppId,
    type GatewayAppEntry,
} from './catalog.ts';
import { fetchAppsMeta, saveAppsMeta, type AccessTokenProvider, type AppsMeta } from './meta.ts';
import { APPS_BUTTON_STYLES } from './apps-button-styles.ts';

export const APPS_BUTTON_ELEMENT = 'wb-apps-button';

/** Dots in the dialpad (3x3), like Google's apps button. */
const DIALPAD_DOT_COUNT = 9;

/** Debounce for saving the filter text while typing. */
const FILTER_SAVE_DEBOUNCE_MS = 600;

/** Neutral app icon used only when an app ships neither favicon.svg nor icon.svg. */
const DEFAULT_APP_ICON =
    'data:image/svg+xml,' +
    encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
            '<rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="#8a94a6" stroke-width="2"/>' +
            '<circle cx="8.5" cy="8.5" r="1.5" fill="#8a94a6"/>' +
            '<circle cx="15.5" cy="8.5" r="1.5" fill="#8a94a6"/>' +
            '<circle cx="8.5" cy="15.5" r="1.5" fill="#8a94a6"/>' +
            '<circle cx="15.5" cy="15.5" r="1.5" fill="#8a94a6"/>' +
            '</svg>',
    );

function makeElement<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text?: string,
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className !== '') node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/**
 * Node smoke scripts import shells that import this package. Without a DOM
 * there is no element to extend, so fall back to a plain class; in a
 * browser this is always the real HTMLElement.
 */
const HTMLElementBase: typeof HTMLElement =
    typeof globalThis.HTMLElement === 'function' ? globalThis.HTMLElement : (class {} as unknown as typeof HTMLElement);

export class AppsButtonElement extends HTMLElementBase {
    private abort: AbortController | null = null;
    private saveChain: Promise<void> = Promise.resolve();
    private button: HTMLButtonElement | null = null;
    private panel: HTMLElement | null = null;
    private sections: HTMLElement | null = null;
    private searchInput: HTMLInputElement | null = null;
    private saveNote: HTMLElement | null = null;
    private entries: GatewayAppEntry[] = [];
    private meta: AppsMeta = { appsFilter: '', appsPinned: [] };
    private accessTokenValue: AccessTokenProvider | null = null;

    /**
     * Host-supplied OAuth token getter for cross-origin meta calls.
     * Null means cookie auth (same-origin hosts need nothing).
     *
     * Setting it after connect reloads meta with bearer auth: hosts assign
     * it from a render ref, which runs after connectedCallback's first
     * (cookie-mode) load has already started.
     */
    get accessTokenProvider(): AccessTokenProvider | null {
        return this.accessTokenValue;
    }

    set accessTokenProvider(provider: AccessTokenProvider | null) {
        const wasNull = this.accessTokenValue === null;
        this.accessTokenValue = provider;
        if (provider !== null && wasNull && this.button !== null && !this.dirty) {
            void this.load();
        }
    }
    private saveTimer: ReturnType<typeof setTimeout> | null = null;
    private dirty = false;
    private saveFailed = false;

    constructor() {
        super();
        this.attachShadow({ mode: 'open' });
    }

    connectedCallback(): void {
        // A reconnected element needs a fresh controller: an aborted signal
        // stays aborted, and the first load's fetches must not be dead on arrival.
        if (this.abort === null || this.abort.signal.aborted) {
            this.abort = new AbortController();
        }
        if (this.button !== null) {
            // A panel left open across a disconnect lost its document
            // listeners; reattach them so outside-click and Escape work.
            if (this.panel !== null && !this.panel.hidden) {
                document.addEventListener('click', this.onDocumentClick, true);
                document.addEventListener('keydown', this.onDocumentKeydown, true);
            }
            void this.load();
            return;
        }
        this.buildDom();
        void this.load();
    }

    disconnectedCallback(): void {
        this.abort?.abort();
        if (this.saveTimer !== null) clearTimeout(this.saveTimer);
        document.removeEventListener('click', this.onDocumentClick, true);
        document.removeEventListener('keydown', this.onDocumentKeydown, true);
    }

    private get identityBase(): string {
        const attr = this.getAttribute('identity-base')?.trim();
        return attr !== undefined && attr !== '' ? attr.replace(/\/+$/, '') : window.location.origin + '/user-api';
    }

    private get catalogUrl(): string {
        const attr = this.getAttribute('catalog-url')?.trim();
        return attr !== undefined && attr !== '' ? attr : this.gatewayBase + '/apps.json';
    }

    private get gatewayBase(): string {
        const attr = this.getAttribute('gateway-base')?.trim();
        return attr !== undefined && attr !== '' ? attr.replace(/\/+$/, '') : window.location.origin;
    }

    /** Host-declared current app wins; URL path inference is the fallback. */
    private currentAppId(): string | null {
        const attr = this.getAttribute('current-app')?.trim();
        if (attr !== undefined && attr !== '') return attr;
        return currentAppId(this.entries, window.location.pathname);
    }

    private buildDom(): void {
        const root = this.shadowRoot;
        if (root === null) return;
        const style = makeElement('style', '');
        style.textContent = APPS_BUTTON_STYLES;
        root.append(style);

        const button = makeElement('button', 'launcher-button');
        button.type = 'button';
        button.setAttribute('aria-label', 'Apps');
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-expanded', 'false');
        button.title = 'Apps';
        button.append(buildDialpad());
        button.addEventListener('click', () => this.toggle());
        root.append(button);
        this.button = button;

        const panel = makeElement('div', 'panel');
        panel.hidden = true;
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', 'Apps');
        root.append(panel);
        this.panel = panel;
    }

    private async load(): Promise<void> {
        // Capture the controller this load belongs to; a disconnect/reconnect
        // swaps it, and the stale load must not write into the new session.
        const signal = this.abort?.signal ?? new AbortController().signal;
        const doFetch: typeof globalThis.fetch = (input, init) => fetch(input, { ...init, signal });
        const catalogPromise = this.loadCatalog(doFetch);
        const metaOptions = {
            fetch: doFetch,
            ...(this.accessTokenValue !== null ? { accessToken: this.accessTokenValue } : {}),
        };
        const metaPromise = fetchAppsMeta(this.identityBase, metaOptions).catch(() => null);
        const [entries, meta] = await Promise.all([catalogPromise, metaPromise]);
        if (signal.aborted) return;
        this.entries = entries;
        // Never clobber edits made while the fetch was in flight.
        if (meta !== null && !this.dirty) this.meta = meta;
        const searchFocused = this.searchInput !== null && this.shadowRoot?.activeElement === this.searchInput;
        this.renderPanel();
        if (searchFocused) {
            this.searchInput?.focus();
            const end = this.searchInput?.value.length ?? 0;
            this.searchInput?.setSelectionRange(end, end);
        }
    }

    private async loadCatalog(doFetch: typeof globalThis.fetch): Promise<GatewayAppEntry[]> {
        try {
            const response = await doFetch(this.catalogUrl);
            if (!response.ok) return [];
            return parseGatewayCatalog(await response.json());
        } catch {
            return [];
        }
    }

    private toggle(): void {
        if (this.panel === null || this.button === null) return;
        if (this.panel.hidden) {
            this.renderPanel();
            this.panel.hidden = false;
            this.button.setAttribute('aria-expanded', 'true');
            document.addEventListener('click', this.onDocumentClick, true);
            document.addEventListener('keydown', this.onDocumentKeydown, true);
            this.searchInput?.focus();
        } else {
            this.close(false);
        }
    }

    private close(restoreFocus: boolean): void {
        if (this.panel === null || this.button === null) return;
        this.panel.hidden = true;
        this.button.setAttribute('aria-expanded', 'false');
        document.removeEventListener('click', this.onDocumentClick, true);
        document.removeEventListener('keydown', this.onDocumentKeydown, true);
        if (this.dirty) void this.saveNow();
        // Keyboard close returns focus to the button; a pointer close must
        // not steal focus from whatever the user clicked next.
        if (restoreFocus) this.button.focus();
    }

    private readonly onDocumentClick = (event: Event): void => {
        // Clicks inside the shadow DOM retarget to the host element here.
        const target = event.target;
        if (target instanceof Node && this.contains(target)) return;
        this.close(false);
    };

    private readonly onDocumentKeydown = (event: Event): void => {
        if (event instanceof KeyboardEvent && event.key === 'Escape') this.close(true);
    };

    private renderPanel(): void {
        const panel = this.panel;
        if (panel === null) return;
        panel.replaceChildren();
        const search = makeElement('input', 'search');
        search.type = 'search';
        search.placeholder = 'Filter apps';
        search.setAttribute('aria-label', 'Filter apps');
        search.value = this.meta.appsFilter;
        search.addEventListener('input', () => {
            this.meta = { ...this.meta, appsFilter: search.value };
            this.dirty = true;
            this.renderSections();
            this.scheduleSave();
        });
        panel.append(search);
        this.searchInput = search;

        const sections = makeElement('div', '');
        panel.append(sections);
        this.sections = sections;
        this.renderSections();

        const note = makeElement('p', 'save-note');
        note.hidden = true;
        panel.append(note);
        this.saveNote = note;
        this.renderSaveNote();
    }

    private renderSections(): void {
        const sections = this.sections;
        if (sections === null) return;
        sections.replaceChildren();
        if (this.entries.length === 0) {
            const empty = makeElement('p', 'empty');
            empty.append('No apps are listed right now. ');
            const link = makeElement('a', '');
            link.href = this.gatewayBase + '/';
            link.textContent = 'Open the gateway';
            empty.append(link);
            sections.append(empty);
            return;
        }
        const filter = this.meta.appsFilter;
        const { pinned, rest } = partitionApps(this.entries, this.meta.appsPinned);
        const currentId = this.currentAppId();
        const pinnedShown = pinned.filter((entry) => matchesFilter(entry, filter));
        const restShown = rest.filter((entry) => matchesFilter(entry, filter));
        if (pinnedShown.length > 0) {
            sections.append(this.buildSection('Pinned', pinnedShown, currentId));
        }
        if (restShown.length > 0) {
            sections.append(this.buildSection(pinnedShown.length > 0 ? 'All apps' : 'Apps', restShown, currentId));
        }
        if (pinnedShown.length === 0 && restShown.length === 0) {
            sections.append(makeElement('p', 'empty', 'No apps match your filter.'));
        }
    }

    private buildSection(title: string, entries: GatewayAppEntry[], currentId: string | null): HTMLElement {
        const section = makeElement('div', '');
        const heading = makeElement('h2', 'section-title', title);
        section.append(heading);
        const grid = makeElement('div', 'grid');
        for (const entry of entries) {
            grid.append(this.buildTile(entry, currentId));
        }
        section.append(grid);
        return section;
    }

    private buildTile(entry: GatewayAppEntry, currentId: string | null): HTMLElement {
        const cell = makeElement('div', '');
        const link = makeElement('a', 'tile');
        link.href = entry.path;
        if (entry.id === currentId) link.setAttribute('aria-current', 'page');

        const icon = this.buildTileIcon(entry);
        link.append(icon, makeElement('span', 'tile-label', entry.label));
        if (entry.id === currentId) {
            link.append(makeElement('span', 'tile-current', 'Current app'));
        }
        cell.append(link);

        const pinned = this.meta.appsPinned.includes(entry.id);
        const pin = makeElement('button', 'pin', pinned ? '\u2605' : '\u2606');
        pin.type = 'button';
        pin.setAttribute('aria-pressed', pinned ? 'true' : 'false');
        const pinLabel = (pinned ? 'Unpin ' : 'Pin ') + entry.label;
        pin.setAttribute('aria-label', pinLabel);
        pin.title = pinLabel;
        pin.addEventListener('click', () => this.togglePin(entry.id));
        const wrap = makeElement('div', 'tile-wrap');
        wrap.replaceChildren(cell, pin);
        return wrap;
    }

    private buildTileIcon(entry: GatewayAppEntry): HTMLImageElement {
        const candidates = appIconPaths(entry.path).map((path) => this.gatewayBase + path);
        const icon = makeElement('img', 'tile-icon');
        icon.alt = '';
        icon.loading = 'lazy';
        icon.decoding = 'async';
        let attempt = 0;
        const show = (): void => {
            icon.src = attempt < candidates.length ? (candidates[attempt] ?? DEFAULT_APP_ICON) : DEFAULT_APP_ICON;
        };
        icon.addEventListener('error', () => {
            if (attempt < candidates.length) {
                attempt += 1;
                show();
                return;
            }
            icon.hidden = true;
        });
        show();
        return icon;
    }

    private togglePin(id: string): void {
        const pinned = this.meta.appsPinned.includes(id);
        const appsPinned = pinned
            ? this.meta.appsPinned.filter((pinnedId) => pinnedId !== id)
            : [...this.meta.appsPinned, id];
        this.meta = { ...this.meta, appsPinned };
        this.dirty = true;
        this.renderSections();
        void this.saveNow();
    }

    private scheduleSave(): void {
        if (this.saveTimer !== null) clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => {
            this.saveTimer = null;
            void this.saveNow();
        }, FILTER_SAVE_DEBOUNCE_MS);
    }

    /**
     * Saves run serialized on a promise chain, and each one snapshots the
     * meta at execution time. Two overlapping saves therefore cannot land
     * out of order and silently revert a newer pin or filter.
     */
    private saveNow(): Promise<void> {
        const run = async (): Promise<void> => {
            if (!this.dirty || this.abort?.signal.aborted) return;
            const meta = { ...this.meta, appsPinned: [...this.meta.appsPinned] };
            const saveOptions = {
                ...(this.accessTokenValue !== null ? { accessToken: this.accessTokenValue } : {}),
            };
            const ok = await saveAppsMeta(this.identityBase, meta, saveOptions).catch(() => false);
            if (this.abort?.signal.aborted) return;
            this.saveFailed = !ok;
            if (ok && meta.appsFilter === this.meta.appsFilter && pinnedEqual(meta.appsPinned, this.meta.appsPinned)) {
                this.dirty = false;
            }
            this.renderSaveNote();
        };
        this.saveChain = this.saveChain.then(run, run);
        return this.saveChain;
    }

    private renderSaveNote(): void {
        const note = this.saveNote;
        if (note === null) return;
        note.hidden = !this.saveFailed;
        if (this.saveFailed) {
            note.textContent = 'Changes are not saved. Sign in to save your filter and pinned apps.';
        }
    }
}

function pinnedEqual(left: readonly string[], right: readonly string[]): boolean {
    return left.length === right.length && left.every((id, index) => id === right[index]);
}

/** Nine-dot dialpad in a box, like Google's apps button. */
function buildDialpad(): HTMLSpanElement {
    const dialpad = makeElement('span', '');
    dialpad.setAttribute('aria-hidden', 'true');
    dialpad.style.display = 'grid';
    dialpad.style.gridTemplateColumns = 'repeat(3, 1fr)';
    dialpad.style.gap = '2.5px';
    dialpad.style.width = '16px';
    dialpad.style.height = '16px';
    for (let dot = 0; dot < DIALPAD_DOT_COUNT; dot += 1) {
        const cell = makeElement('span', '');
        cell.style.width = '3.5px';
        cell.style.height = '3.5px';
        cell.style.borderRadius = '50%';
        cell.style.background = 'currentColor';
        dialpad.append(cell);
    }
    return dialpad;
}

export function registerAppsButton(): void {
    if (globalThis.customElements?.get(APPS_BUTTON_ELEMENT) === undefined) {
        globalThis.customElements?.define(APPS_BUTTON_ELEMENT, AppsButtonElement);
    }
}

registerAppsButton();

declare global {
    interface HTMLElementTagNameMap {
        'wb-apps-button': AppsButtonElement;
    }
}
