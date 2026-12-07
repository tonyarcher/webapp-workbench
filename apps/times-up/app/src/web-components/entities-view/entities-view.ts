import { type EntityIndexEntry } from '../../services/api/discover/api-entities';
import { navigate } from '../../packages/core/router';
import { formatDate } from '../../packages/util/dates';
import styles from './entities-view.css?inline';
import { entitiesApi } from '../../services/api/discover/api-entities';

const MAX_ENTITIES_TO_FETCH = 100;

/** Group index entries into Authors / Topics / Muted sections. */
export function entitySections(entries: EntityIndexEntry[]): Array<{ heading: string; entries: EntityIndexEntry[] }> {
    const active = entries.filter((e) => !e.muted);
    const muted = entries.filter((e) => e.muted);
    const sections: Array<{ heading: string; entries: EntityIndexEntry[] }> = [
        { heading: 'Authors', entries: active.filter((e) => e.kind === 'author') },
        { heading: 'Topics', entries: active.filter((e) => e.kind === 'topic') },
    ];
    if (muted.length > 0) sections.push({ heading: 'Muted', entries: muted });
    return sections.filter((s) => s.entries.length > 0);
}

export class EntitiesView extends HTMLElement {
    private entries: EntityIndexEntry[] = [];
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
        try {
            this.entries = await entitiesApi.index(MAX_ENTITIES_TO_FETCH);
        } catch {
            this.entries = [];
        }
        this.loading = false;
        this.paint();
    }

    private async unmute(key: string) {
        try {
            await entitiesApi.unmute(key);
        } catch {
            // keep the row; a refresh will resync
        }
        await this.load();
    }

    private paint() {
        if (!this.root) return;
        this.root.replaceChildren();
        const toolbar = document.createElement('div');
        toolbar.className = 'toolbar';
        const heading = document.createElement('h2');
        heading.textContent = 'Entities';
        const meta = document.createElement('span');
        meta.className = 'meta';
        meta.textContent = `${this.entries.length} recurring`;
        toolbar.append(heading, meta);
        this.root.appendChild(toolbar);
        const body = document.createElement('div');
        body.className = 'body';
        body.tabIndex = 0;
        if (this.loading) {
            body.appendChild(this.message('Loading entities…'));
        } else if (this.entries.length === 0) {
            body.appendChild(this.message('No recurring authors or topics in your feeds yet.'));
        } else {
            for (const section of entitySections(this.entries)) body.appendChild(this.section(section));
        }
        this.root.appendChild(body);
    }

    private message(text: string): HTMLDivElement {
        const node = document.createElement('div');
        node.className = 'empty';
        node.textContent = text;
        return node;
    }

    private section(section: { heading: string; entries: EntityIndexEntry[] }): HTMLElement {
        const wrap = document.createElement('section');
        wrap.className = 'entity-section';
        const heading = document.createElement('h3');
        heading.textContent = section.heading;
        wrap.appendChild(heading);
        const list = document.createElement('ul');
        list.className = 'entity-list';
        for (const entry of section.entries) list.appendChild(this.row(entry));
        wrap.appendChild(list);
        return wrap;
    }

    private row(entry: EntityIndexEntry): HTMLLIElement {
        const li = document.createElement('li');
        li.className = 'entity-row';
        const open = document.createElement('button');
        open.className = 'entity-open';
        open.type = 'button';
        open.textContent = entry.label;
        open.addEventListener('click', () => navigate({ kind: 'dossier', key: entry.key }));
        li.appendChild(open);
        const meta = document.createElement('span');
        meta.className = 'entity-meta';
        meta.textContent = `${entry.mentionCount} mentions · ${entry.sourceCount} sources · since ${formatDate(entry.firstSeen)}`;
        li.appendChild(meta);
        if (entry.muted) {
            const unmute = document.createElement('button');
            unmute.className = 'btn';
            unmute.type = 'button';
            unmute.textContent = 'Unmute';
            unmute.setAttribute('aria-label', `Unmute ${entry.label}`);
            unmute.addEventListener('click', () => void this.unmute(entry.key));
            li.appendChild(unmute);
        }
        return li;
    }
}

customElements.define('entities-view', EntitiesView);
