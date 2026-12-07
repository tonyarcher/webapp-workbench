import { type AlertGroup } from '../../services/api/system/api-alerts';
import { type ClusterMember, type TopicCluster } from '../../services/api/discover/api-clusters';
import { breakingClusters, CLUSTER_FETCH_LIMIT } from '../../services/alerts/cluster-alerts';
import { clearFocusSession, loadFocusSession, stageFocusSeed } from '../../services/reading/focus-session';
import { navigate } from '../../packages/core/router';
import { formatDate } from '../../packages/util/dates';
import type { Article } from '../../packages/core/types';
import { el } from './alerts-view-dom';
import { alertsApi } from '../../services/api/system/api-alerts';
import styles from './alerts-view.css?inline';
import { clustersApi } from '../../services/api/discover/api-clusters';

/** A small in-app alerts inbox. Each hit deep-links to the source row. */
export class AlertsView extends HTMLElement {
    private root: HTMLDivElement | null = null;
    private groups: AlertGroup[] = [];
    private breaking: TopicCluster[] = [];
    private expanded: string[] = [];
    private members: Record<string, ClusterMember[]> = {};
    private membersLoading: string[] = [];
    private loading = true;
    private loadError = false;
    private generation = 0;

    connectedCallback(): void {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        shadow.appendChild(style);
        this.root = el('div', 'view');
        shadow.appendChild(this.root);
        void this.load();
    }

    disconnectedCallback(): void {
        this.generation++;
    }

    private async load(): Promise<void> {
        const gen = ++this.generation;
        this.loading = true;
        this.loadError = false;
        this.paint();
        try {
            const groups = await alertsApi.alerts();
            if (gen !== this.generation || !this.isConnected) return;
            this.groups = groups;
        } catch {
            if (gen !== this.generation || !this.isConnected) return;
            this.groups = [];
            this.breaking = [];
            this.loadError = true;
        }
        // Breaking clusters are additive: their fetch never fails the inbox.
        try {
            const clusters = await clustersApi.top(CLUSTER_FETCH_LIMIT);
            if (gen !== this.generation || !this.isConnected) return;
            this.breaking = breakingClusters(clusters);
        } catch {
            if (gen !== this.generation || !this.isConnected) return;
            this.breaking = [];
        }
        this.loading = false;
        this.paint();
    }

    private toggleBreaking(id: string): void {
        const gen = this.generation;
        if (this.expanded.includes(id)) {
            this.expanded = this.expanded.filter((open) => open !== id);
            this.paint();
            return;
        }
        this.expanded = [...this.expanded, id];
        if (!this.members[id] && !this.membersLoading.includes(id)) {
            this.membersLoading = [...this.membersLoading, id];
            void clustersApi
                .members(id)
                .then((members) => {
                    if (gen !== this.generation || !this.isConnected) return;
                    this.members = { ...this.members, [id]: members };
                    this.membersLoading = this.membersLoading.filter((loading) => loading !== id);
                    this.paint();
                })
                .catch(() => {
                    if (gen !== this.generation || !this.isConnected) return;
                    this.members = { ...this.members, [id]: [] };
                    this.membersLoading = this.membersLoading.filter((loading) => loading !== id);
                    this.paint();
                });
        }
        this.paint();
    }

    private openClusterMember(id: string): void {
        this.dispatchEvent(new CustomEvent('open-cluster-member', { detail: { id }, bubbles: true, composed: true }));
    }

    private open(article: Article): void {
        const items = this.groups.flatMap((g) => g.hits);
        this.dispatchEvent(
            new CustomEvent('open-article', {
                detail: { article, index: items.findIndex((a) => a.id === article.id), items },
                bubbles: true,
                composed: true,
            }),
        );
    }

    private breakingSection(cluster: TopicCluster): HTMLElement {
        const section = el('section', 'alert');
        const head = el('div', 'alert-head');
        head.appendChild(el('h3', undefined, 'Breaking: ' + cluster.label));
        head.appendChild(el('span', 'alert-count', cluster.memberCount + ' sources'));
        section.appendChild(head);
        const open = this.expanded.includes(cluster.id);
        const toggle = el('button', 'alert-hit', open ? 'Hide sources' : 'Show sources');
        toggle.setAttribute('aria-expanded', String(open));
        toggle.addEventListener('click', () => this.toggleBreaking(cluster.id));
        section.appendChild(toggle);
        if (open) {
            if (this.membersLoading.includes(cluster.id)) {
                section.appendChild(el('div', 'empty', 'Loading sources...'));
            } else {
                const members = this.members[cluster.id] ?? [];
                if (!members.length) section.appendChild(el('div', 'empty', 'No member stories in your library.'));
                for (const member of members) {
                    const row = el('button', 'alert-hit');
                    row.appendChild(el('span', 'hit-title', member.title));
                    row.appendChild(el('span', 'hit-date', formatDate(member.publishedAt)));
                    row.addEventListener('click', () => this.openClusterMember(member.id));
                    section.appendChild(row);
                }
            }
        }
        return section;
    }

    private paint(): void {
        if (!this.root) return;
        const toolbar = el('div', 'toolbar');
        toolbar.appendChild(el('h2', undefined, 'Alerts'));
        const hits = this.groups.flatMap((group) => group.hits);
        const focus = el('button', 'btn', 'Focus these');
        focus.disabled = this.loading || hits.length === 0;
        focus.addEventListener('click', () => {
            if (
                loadFocusSession() &&
                !window.confirm('Start a new focus session from these alerts? The current session will be replaced.')
            ) {
                return;
            }
            clearFocusSession();
            stageFocusSeed(hits);
            navigate({ kind: 'focus' });
        });
        toolbar.appendChild(focus);
        const body = el('div', 'body');
        body.tabIndex = 0;
        if (this.loading) {
            body.appendChild(el('div', 'empty', 'Loading…'));
        } else {
            if (this.loadError) {
                const err = el('div', 'empty error', 'Could not load alerts. Check your connection and try again.');
                err.setAttribute('role', 'alert');
                body.appendChild(err);
            } else if (!this.groups.length && !this.breaking.length) {
                body.appendChild(
                    el('div', 'empty', 'No alerts yet. Flag a saved search as an alert to watch it here.'),
                );
            }
            for (const cluster of this.breaking) {
                body.appendChild(this.breakingSection(cluster));
            }
            for (const group of this.groups) {
                const section = el('section', 'alert');
                const head = el('div', 'alert-head');
                head.appendChild(el('h3', undefined, group.title));
                head.appendChild(el('span', 'alert-count', `${group.hits.length} new`));
                section.appendChild(head);
                for (const hit of group.hits) {
                    const row = el('button', 'alert-hit');
                    row.appendChild(el('span', 'hit-title', hit.title));
                    row.appendChild(el('span', 'hit-date', formatDate(hit.published)));
                    row.addEventListener('click', () => this.open(hit));
                    section.appendChild(row);
                }
                body.appendChild(section);
            }
        }
        this.root.replaceChildren(toolbar, body);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'alerts-view': AlertsView;
    }
}

customElements.define('alerts-view', AlertsView);
