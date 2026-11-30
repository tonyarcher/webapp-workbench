import { loadMuteRules, saveMuteRules, type MuteRule } from '../../services/mute-rules';
import {
    fetchMuteRules,
    loadMuteVersion,
    MuteSyncConflict,
    resolveMuteRules,
    saveMuteVersion,
    syncMuteRules,
    type MuteRulesResponse,
} from '../../services/mute-sync';
import styles from './mute-filters-view.css?inline';

export class MuteFiltersView extends HTMLElement {
    private rules: MuteRule[] = [];
    private root: HTMLDivElement | null = null;
    private version = loadMuteVersion();
    private conflict: MuteRulesResponse | null = null;
    private loading = true;
    private busy = false;
    private message = '';
    private generation = 0;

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
    }

    private async load(): Promise<void> {
        const generation = ++this.generation;
        this.loading = true;
        this.paint();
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

    private persist(next: MuteRule[]): void {
        this.rules = next;
        saveMuteRules(this.rules);
        if (next.some((rule) => !rule.terms.some((term) => term.trim()))) {
            this.message = 'Finish or delete the empty rule before syncing.';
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
                id: crypto.randomUUID(),
                terms: [''],
                match: 'title',
                enabled: true,
                scope: { kind: 'all' },
            };
            this.persist([...this.rules, rule]);
        });
        toolbar.appendChild(add);
        this.root.appendChild(toolbar);
        if (this.loading) this.root.appendChild(this.text('Loading mute rules…'));
        if (this.message) {
            const message = this.text(this.message);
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
            list.className = 'list';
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
        row.className = 'row';
        const input = document.createElement('input');
        input.type = 'text';
        input.value = rule.terms.join(', ');
        input.placeholder = 'Terms (comma-separated)';
        input.addEventListener('change', () => {
            rule.terms = input.value
                .split(',')
                .map((term) => term.trim())
                .filter(Boolean);
            this.persist(this.rules);
        });
        const remove = document.createElement('button');
        remove.className = 'btn danger';
        remove.textContent = 'Delete';
        remove.disabled = this.busy;
        remove.addEventListener('click', () => this.persist(this.rules.filter((item) => item.id !== rule.id)));
        row.append(input, remove);
        return row;
    }

    private text(value: string): HTMLParagraphElement {
        const element = document.createElement('p');
        element.textContent = value;
        return element;
    }
}

customElements.define('mute-filters-view', MuteFiltersView);
