import {
    createMuteRuleId,
    loadMuteRules,
    previewMutedArticles,
    saveMuteRules,
    type FeedFolderLookup,
    type MuteMatch,
    type MuteMode,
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
import type { Article, Feed, Folder } from '../../packages/core/types';
import styles from './mute-filters-view.css?inline';
import { libraryApi } from '../../services/api';
import { articlesApi } from '../../services/api';

const MATCH_OPTIONS: { value: MuteMatch; label: string }[] = [
    { value: 'title', label: 'Title' },
    { value: 'body', label: 'Body' },
    { value: 'either', label: 'Title or body' },
    { value: 'author', label: 'Author' },
    { value: 'domain', label: 'Domain' },
];

const MODE_OPTIONS: { value: MuteMode; label: string }[] = [
    { value: 'plain', label: 'Plain text' },
    { value: 'pattern', label: 'Pattern (* ?)' },
];

export class MuteFiltersView extends HTMLElement {
    private rules: MuteRule[] = [];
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
        this.paint();
        void this.loadPreviewData();
        try {
            const remote = await fetchMuteRules();
            if (!this.isConnected || generation !== this.generation) return;
            const resolution = resolveMuteRules(loadMuteRules(), remote);
            this.version = remote.version;
            saveMuteVersion(this.version);
            this.conflict = resolution.conflict ? remote : null;
            this.rules = resolution.rules;
            saveMuteRules(this.rules);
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
        if (useLocal) {
            this.version = this.conflict.version;
            saveMuteVersion(this.version);
            this.conflict = null;
            void this.push();
            return;
        }
        this.rules = this.conflict.rules;
        this.version = this.conflict.version;
        saveMuteRules(this.rules);
        saveMuteVersion(this.version);
        this.conflict = null;
        this.message = 'Server mute rules loaded.';
        this.paint();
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
        add.disabled = this.loading || this.busy;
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
            for (const rule of this.rules) list.appendChild(this.ruleRow(rule));
            body.appendChild(list);
        }
        this.root.appendChild(body);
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

    private ruleRow(rule: MuteRule): HTMLLIElement {
        const row = document.createElement('li');
        row.className = `rule${rule.enabled ? '' : ' disabled'}`;

        const main = document.createElement('div');
        main.className = 'rule-main';

        const enabledLabel = document.createElement('label');
        enabledLabel.className = 'rule-toggle';
        const enabled = document.createElement('input');
        enabled.type = 'checkbox';
        enabled.checked = rule.enabled;
        enabled.addEventListener('change', () => {
            rule.enabled = enabled.checked;
            this.persist([...this.rules]);
        });
        const enabledText = document.createElement('span');
        enabledText.textContent = rule.enabled ? 'Enabled' : 'Disabled';
        enabledLabel.append(enabled, enabledText);
        main.appendChild(enabledLabel);

        const termsField = this.field('Terms (comma-separated)');
        const input = document.createElement('input');
        input.type = 'text';
        input.value = rule.terms.join(', ');
        input.placeholder = 'Terms (comma-separated)';
        input.addEventListener('change', () => {
            rule.terms = input.value
                .split(',')
                .map((term) => term.trim())
                .filter(Boolean);
            this.persist([...this.rules]);
        });
        termsField.appendChild(input);
        main.appendChild(termsField);

        const controls = document.createElement('div');
        controls.className = 'row';
        controls.appendChild(
            this.selectField('Match', MATCH_OPTIONS, rule.match, (value) => {
                rule.match = value as MuteMatch;
                this.persist([...this.rules]);
            }),
        );
        controls.appendChild(
            this.selectField('Mode', MODE_OPTIONS, rule.mode, (value) => {
                rule.mode = value as MuteMode;
                this.persist([...this.rules]);
            }),
        );
        controls.appendChild(
            this.selectField(
                'Scope',
                [
                    { value: 'all', label: 'All folders' },
                    { value: 'folders', label: 'Selected folders' },
                ],
                rule.scope.kind,
                (value) => {
                    rule.scope =
                        value === 'folders'
                            ? {
                                  kind: 'folders',
                                  folderIds: rule.scope.kind === 'folders' ? [...rule.scope.folderIds] : [],
                              }
                            : { kind: 'all' };
                    this.persist([...this.rules]);
                },
            ),
        );
        main.appendChild(controls);

        if (rule.scope.kind === 'folders') {
            main.appendChild(this.folderPicker(rule as MuteRule & { scope: { kind: 'folders'; folderIds: string[] } }));
        }

        const previewBtn = document.createElement('button');
        previewBtn.className = 'btn';
        previewBtn.type = 'button';
        previewBtn.textContent = this.previewRuleId === rule.id ? 'Hide preview' : 'Test drive';
        previewBtn.addEventListener('click', () => {
            this.previewRuleId = this.previewRuleId === rule.id ? null : rule.id;
            this.paint();
        });
        const actions = document.createElement('div');
        actions.className = 'actions';
        actions.appendChild(previewBtn);
        const remove = document.createElement('button');
        remove.className = 'btn danger';
        remove.textContent = 'Delete';
        remove.disabled = this.busy;
        remove.addEventListener('click', () => {
            this.previewRuleId = this.previewRuleId === rule.id ? null : this.previewRuleId;
            this.persist(this.rules.filter((item) => item.id !== rule.id));
        });
        actions.appendChild(remove);
        main.appendChild(actions);

        if (this.previewRuleId === rule.id) main.appendChild(this.previewBox(rule));

        row.appendChild(main);
        return row;
    }

    private field(label: string): HTMLLabelElement {
        const wrap = document.createElement('label');
        wrap.className = 'field';
        const span = document.createElement('span');
        span.textContent = label;
        wrap.appendChild(span);
        return wrap;
    }

    private selectField(
        label: string,
        options: { value: string; label: string }[],
        selected: string,
        onChange: (value: string) => void,
    ): HTMLLabelElement {
        const wrap = document.createElement('label');
        wrap.className = 'field inline';
        const span = document.createElement('span');
        span.textContent = label;
        const select = document.createElement('select');
        for (const opt of options) {
            const option = document.createElement('option');
            option.value = opt.value;
            option.textContent = opt.label;
            option.selected = opt.value === selected;
            select.appendChild(option);
        }
        select.addEventListener('change', () => onChange(select.value));
        wrap.append(span, select);
        return wrap;
    }

    private folderPicker(rule: MuteRule & { scope: { kind: 'folders'; folderIds: string[] } }): HTMLElement {
        const fieldset = document.createElement('fieldset');
        fieldset.className = 'folder-picker';
        const legend = document.createElement('legend');
        legend.textContent = 'Folders';
        fieldset.appendChild(legend);
        const grid = document.createElement('div');
        grid.className = 'folder-grid';
        if (!this.folders.length) {
            const empty = document.createElement('p');
            empty.className = 'hint';
            empty.textContent = 'No folders available.';
            fieldset.appendChild(empty);
        } else {
            for (const folder of this.folders) {
                const label = document.createElement('label');
                label.className = 'folder-opt';
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = rule.scope.folderIds.includes(folder.id);
                cb.addEventListener('change', () => {
                    if (rule.scope.kind !== 'folders') return;
                    const ids = new Set(rule.scope.folderIds);
                    if (cb.checked) ids.add(folder.id);
                    else ids.delete(folder.id);
                    rule.scope = { kind: 'folders', folderIds: [...ids] };
                    this.persist([...this.rules]);
                });
                label.append(cb, document.createTextNode(folder.title || folder.id));
                grid.appendChild(label);
            }
            fieldset.appendChild(grid);
        }
        return fieldset;
    }

    private previewBox(rule: MuteRule): HTMLElement {
        const box = document.createElement('div');
        box.className = 'preview';
        if (!rule.terms.some((t) => t.trim())) {
            box.appendChild(this.text('Add a term to preview matches.'));
            return box;
        }
        if (!this.articles.length) {
            box.appendChild(this.text('No recent articles loaded for preview.'));
            return box;
        }
        const lookup = this.folderLookup();
        const preview = previewMutedArticles(this.articles, rule, lookup);
        box.appendChild(this.text(`Would hide ${preview.hidden} of ${preview.total} recent articles.`));
        if (preview.samples.length) {
            const list = document.createElement('ul');
            list.className = 'preview-list';
            for (const sample of preview.samples) {
                const item = document.createElement('li');
                item.textContent = sample;
                list.appendChild(item);
            }
            box.appendChild(list);
        }
        return box;
    }

    private text(value: string): HTMLParagraphElement {
        const element = document.createElement('p');
        element.textContent = value;
        return element;
    }
}

customElements.define('mute-filters-view', MuteFiltersView);
