import {
    createMuteRuleId,
    loadMuteRules,
    saveMuteRules,
    type FeedFolderLookup,
    type MuteRule,
} from '../../services/filters/mute-rules';
import {
    fetchMuteRules,
    loadMuteVersion,
    MuteSyncConflict,
    resolveMuteRules,
    saveMuteVersion,
    syncMuteRules,
    type MuteRulesResponse,
} from '../../services/syncing/mute-sync';
import {
    expandBundleRules,
    loadBundles,
    saveBundles,
    type KeywordBundle,
} from '../../services/filters/keyword-bundles';
import type { Article, Feed, Folder } from '../../packages/core/types';
import { buildBundleEditor, type BundleEditorState } from './bundle-editor';
import { ruleRow, type RuleListHost } from './rule-list';
import styles from './mute-filters-view.css?inline';
import { libraryApi } from '../../services/api';
import { articlesApi } from '../../services/api';

export class MuteFiltersView extends HTMLElement {
    private rules: MuteRule[] = [];
    private bundles: KeywordBundle[] = [];
    private root: HTMLDivElement | null = null;
    private version = loadMuteVersion();
    private conflict: MuteRulesResponse | null = null;
    private loading = true;
    private busy = false;
    private message = '';
    private generation = 0;
    private previewGeneration = 0;
    private folders: Folder[] = [];
    private feeds: Feed[] = [];
    private articles: Article[] = [];
    private previewRuleId: string | null = null;

    connectedCallback(): void {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'view';
        shadow.appendChild(this.root);
        void this.load();
    }

    disconnectedCallback(): void {
        this.generation += 1;
        this.previewGeneration += 1;
    }

    private async load(): Promise<void> {
        const generation = ++this.generation;
        this.loading = true;
        this.bundles = loadBundles();
        this.paint();
        void this.loadPreviewData();
        let expandedChanged = false;
        try {
            const remote = await fetchMuteRules();
            if (!this.isConnected || generation !== this.generation) return;
            const resolution = resolveMuteRules(loadMuteRules(), remote);
            this.version = remote.version;
            saveMuteVersion(this.version);
            this.conflict = resolution.conflict ? remote : null;
            this.rules = resolution.rules;
            // Each bundle owns one mute rule; re-expand so a bundle saved in an
            // earlier session matches its rule list without waiting for an edit.
            // A conflict waits for the reader's choice: expanding (and then
            // pushing) here would silently pick local rules over the server
            // copy before "Use local rules" was ever clicked.
            if (!resolution.conflict) {
                const expanded = expandBundleRules(this.rules, this.bundles);
                expandedChanged = JSON.stringify(expanded) !== JSON.stringify(this.rules);
                if (expandedChanged) {
                    this.rules = expanded;
                    saveMuteRules(this.rules);
                }
            }
            if (resolution.pushLocal) {
                this.loading = false;
                await this.push();
                return;
            }
        } catch (err) {
            if (!this.isConnected || generation !== this.generation) return;
            this.message = err instanceof Error ? err.message : 'Mute sync failed. Local rules still work.';
        } finally {
            if (this.isConnected && generation === this.generation) {
                this.loading = false;
                this.paint();
            }
        }
        if (expandedChanged && this.isConnected && generation === this.generation) void this.push();
    }

    private async loadPreviewData(): Promise<void> {
        const generation = ++this.previewGeneration;
        try {
            const [library, feedsRes, page] = await Promise.all([
                libraryApi.folders().catch(() => ({ folders: [] as Folder[], savedSearches: [] })),
                libraryApi.feeds().catch(() => ({ feeds: [] as Feed[] })),
                articlesApi.page({ limit: 100 }).catch(() => ({ items: [] as Article[] })),
            ]);
            if (!this.isConnected || generation !== this.previewGeneration) return;
            this.folders = library.folders ?? [];
            this.feeds = feedsRes.feeds ?? [];
            this.articles = page.items ?? [];
            this.paint();
        } catch {
            // Preview is optional; rules still work.
        }
    }

    private persist(next: MuteRule[]): void {
        this.rules = next;
        saveMuteRules(this.rules);
        if (next.some((rule) => !rule.terms.some((term) => term.trim()))) {
            this.message = 'Finish or delete the empty rule before syncing.';
            this.paint();
            return;
        }
        if (next.some((rule) => rule.scope.kind === 'folders' && rule.scope.folderIds.length === 0)) {
            this.message = 'Select at least one folder for folder-scoped rules before syncing.';
            this.paint();
            return;
        }
        void this.push();
    }

    private async push(): Promise<void> {
        const generation = ++this.generation;
        this.busy = true;
        this.message = '';
        this.paint();
        const syncable = this.rules.filter((rule) => rule.terms.some((term) => term.trim()));
        try {
            const response = await syncMuteRules(syncable, this.version);
            if (!this.isConnected || generation !== this.generation) return;
            this.version = response.version;
            saveMuteVersion(this.version);
            this.rules = response.rules;
            saveMuteRules(this.rules);
            this.conflict = null;
            this.message = 'Mute rules synced.';
        } catch (err) {
            if (!this.isConnected || generation !== this.generation) return;
            if (err instanceof MuteSyncConflict) {
                this.conflict = { version: err.version, rules: err.rules };
                this.message = 'Server rules changed. Choose which rules to keep.';
            } else {
                this.message = 'Saved locally. Server sync is pending.';
            }
        } finally {
            if (this.isConnected && generation === this.generation) {
                this.busy = false;
                this.paint();
            }
        }
    }

    private choose(useLocal: boolean): void {
        if (!this.conflict) return;
        const serverRules = this.conflict.rules;
        this.version = this.conflict.version;
        saveMuteVersion(this.version);
        this.conflict = null;
        if (useLocal) {
            // Local rules are the basis; re-expand so the push carries the
            // current bundle rules with them.
            this.rules = expandBundleRules(this.rules, this.bundles);
            saveMuteRules(this.rules);
            void this.push();
            return;
        }
        // Adopt the server copy, then re-assert the rules the local bundles
        // own and push them: without the push the next mount would raise the
        // same conflict again, and without the expansion the server copy
        // would silently drop a bundle's rule.
        this.rules = expandBundleRules(serverRules, this.bundles);
        const changed = JSON.stringify(this.rules) !== JSON.stringify(serverRules);
        saveMuteRules(this.rules);
        this.message = changed
            ? 'Server mute rules loaded; bundle rules re-applied from your bundles.'
            : 'Server mute rules loaded.';
        this.paint();
        if (changed) void this.push();
    }

    private folderLookup(): FeedFolderLookup {
        const map = new Map<string, string[]>();
        for (const feed of this.feeds) {
            if (feed.folderIds?.length) map.set(feed.id, [...feed.folderIds]);
        }
        return map;
    }

    private paint(): void {
        if (!this.root) return;
        this.root.replaceChildren();
        const toolbar = document.createElement('div');
        toolbar.className = 'toolbar';
        const heading = document.createElement('h2');
        heading.textContent = 'Mute filters';
        toolbar.appendChild(heading);
        const add = document.createElement('button');
        add.className = 'btn';
        add.textContent = 'Add rule';
        add.disabled = this.loading || this.busy || this.conflict !== null;
        add.setAttribute('data-setting', 'add-rule');
        add.addEventListener('click', () => {
            const rule: MuteRule = {
                id: createMuteRuleId(),
                terms: [''],
                match: 'title',
                mode: 'plain',
                enabled: true,
                scope: { kind: 'all' },
            };
            this.previewRuleId = rule.id;
            this.persist([...this.rules, rule]);
        });
        toolbar.appendChild(add);
        this.root.appendChild(toolbar);
        if (this.loading) this.root.appendChild(this.text('Loading mute rules...'));
        if (this.message) {
            const message = this.text(this.message);
            message.className = 'status';
            message.setAttribute('role', 'status');
            this.root.appendChild(message);
        }
        if (this.conflict) this.root.appendChild(this.conflictBox());
        const body = document.createElement('div');
        body.className = 'body';
        body.tabIndex = 0;
        body.setAttribute('data-setting', 'mute-rules');
        if (!this.rules.length) {
            body.appendChild(this.text('No mute rules. Add one to hide noisy articles.'));
        } else {
            const list = document.createElement('ul');
            list.className = 'rules';
            const host = this.ruleListHost();
            for (const rule of this.rules) list.appendChild(ruleRow(host, rule));
            body.appendChild(list);
        }
        body.appendChild(buildBundleEditor(this.bundleEditorState()));
        this.root.appendChild(body);
    }

    private ruleListHost(): RuleListHost {
        return {
            rules: this.rules,
            folders: this.folders,
            articles: this.articles,
            busy: this.busy,
            bundles: this.bundles,
            // A pending conflict freezes every control that persists, so an
            // edit cannot push the local copy over the server before the
            // reader picks a side.
            locked: this.conflict !== null,
            previewRuleId: this.previewRuleId,
            persist: (next) => this.persist(next),
            setPreview: (ruleId) => {
                this.previewRuleId = ruleId;
                this.paint();
            },
            folderLookup: () => this.folderLookup(),
        };
    }

    private bundleEditorState(): BundleEditorState {
        return {
            bundles: this.bundles,
            rules: this.rules,
            folders: this.folders,
            // Conflict counts as busy: a bundle edit persists rules, and the
            // push would overwrite the server copy and clear the conflict
            // without the reader's choice.
            busy: this.busy || this.loading || this.conflict !== null,
            saveBundles: (next) => {
                this.bundles = next;
                saveBundles(next);
            },
            persistRules: (next) => this.persist(next),
        };
    }

    private conflictBox(): HTMLElement {
        const box = document.createElement('div');
        box.className = 'conflict';
        box.appendChild(this.text('Local and server mute rules differ.'));
        const local = document.createElement('button');
        local.className = 'btn';
        local.textContent = 'Use local rules';
        local.addEventListener('click', () => this.choose(true));
        const remote = document.createElement('button');
        remote.className = 'btn';
        remote.textContent = 'Use server rules';
        remote.addEventListener('click', () => this.choose(false));
        box.append(local, remote);
        return box;
    }

    private text(value: string): HTMLParagraphElement {
        const element = document.createElement('p');
        element.textContent = value;
        return element;
    }
}

customElements.define('mute-filters-view', MuteFiltersView);
