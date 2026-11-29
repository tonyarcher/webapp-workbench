import {
    approveSourceFeed,
    fetchInterestSources,
    fetchSourceCandidates,
    previewSourceApproval,
    undoSourceApproval,
    type CandidateFeedJson,
    type InterestSourceJson,
    type SourceApprovalPreview,
} from '../../services/api-interests';
import { loadSourceApprovals, saveSourceApprovals } from '../../services/source-approvals';
import styles from './sources-settings.css?inline';

function node<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string,
): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

export class SourcesSettings extends HTMLElement {
    private sources: InterestSourceJson[] = [];
    private candidates = new Map<string, CandidateFeedJson[]>();
    private selected = new Map<string, string>();
    private previews = new Map<string, SourceApprovalPreview>();
    private approvals = loadSourceApprovals();
    private busy = new Set<string>();
    private loading = true;
    private error = '';
    private notice = '';
    private root: HTMLDivElement | null = null;

    connectedCallback(): void {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        const root = node('div');
        shadow.append(style, root);
        this.root = root;
        void this.load();
    }

    private async load(): Promise<void> {
        this.loading = true;
        this.error = '';
        this.paint();
        try {
            this.sources = await fetchInterestSources();
        } catch {
            if (!this.isConnected) return;
            this.error = 'Failed to load sources';
        } finally {
            this.loading = false;
            if (this.isConnected) this.paint();
        }
    }

    private statusOf(source: InterestSourceJson): string {
        if (source.skippedAt) return 'Candidate skipped';
        if (source.feedId) return 'Feed linked';
        if (source.validated) return 'Feed found';
        if (source.resolved) return 'Publisher resolved';
        return 'Not resolved yet';
    }

    private setBusy(id: string, value: boolean): void {
        this.busy = value ? new Set(this.busy).add(id) : new Set([...this.busy].filter((item) => item !== id));
    }

    private async findFeeds(source: InterestSourceJson): Promise<void> {
        this.setBusy(source.id, true);
        this.error = '';
        this.notice = '';
        this.paint();
        try {
            const result = await fetchSourceCandidates(source.id);
            if (!this.isConnected) return;
            this.candidates = new Map(this.candidates).set(source.id, result.feeds);
            this.selected = new Map([...this.selected].filter(([id]) => id !== source.id));
            if (!result.feeds.length) this.notice = `No feeds found for ${source.label}.`;
        } catch (err) {
            if (!this.isConnected) return;
            this.error = err instanceof Error ? err.message : 'Feed discovery failed';
        } finally {
            this.setBusy(source.id, false);
            if (this.isConnected) this.paint();
        }
    }

    private async previewSource(source: InterestSourceJson): Promise<void> {
        const url = this.selected.get(source.id);
        if (!url) return;
        const candidate = this.candidates.get(source.id)?.find((feed) => feed.url === url);
        if (!candidate) return;
        this.setBusy(source.id, true);
        this.error = '';
        this.notice = '';
        this.paint();
        try {
            const preview = await previewSourceApproval(source.id, candidate.url, candidate.title);
            if (!this.isConnected) return;
            this.previews = new Map(this.previews).set(source.id, preview);
        } catch (err) {
            if (!this.isConnected) return;
            this.error = err instanceof Error ? err.message : 'Approval preview failed';
        } finally {
            this.setBusy(source.id, false);
            if (this.isConnected) this.paint();
        }
    }

    private async approveSource(source: InterestSourceJson): Promise<void> {
        const url = this.selected.get(source.id);
        if (!url || !this.previews.has(source.id)) return;
        const candidate = this.candidates.get(source.id)?.find((feed) => feed.url === url);
        if (!candidate) return;
        this.setBusy(source.id, true);
        this.error = '';
        this.notice = '';
        this.paint();
        try {
            const result = await approveSourceFeed(source.id, candidate.url, candidate.title);
            if (!this.isConnected) return;
            this.approvals = new Map(this.approvals).set(source.id, { ...result, sourceId: source.id });
            saveSourceApprovals(this.approvals);
            this.notice = `Source approved: ${source.label}.`;
            this.previews = new Map([...this.previews].filter(([id]) => id !== source.id));
            this.candidates = new Map([...this.candidates].filter(([id]) => id !== source.id));
            await this.load();
        } catch (err) {
            if (!this.isConnected) return;
            this.error = err instanceof Error ? err.message : 'Source approval failed';
        } finally {
            this.setBusy(source.id, false);
            if (this.isConnected) this.paint();
        }
    }

    private async undoSource(source: InterestSourceJson): Promise<void> {
        const approval = this.approvals.get(source.id);
        if (!approval) return;
        this.setBusy(source.id, true);
        this.error = '';
        this.notice = '';
        this.paint();
        try {
            await undoSourceApproval(approval.approvalId);
            if (!this.isConnected) return;
            this.approvals = new Map([...this.approvals].filter(([id]) => id !== source.id));
            saveSourceApprovals(this.approvals);
            this.notice = `Source approval undone: ${source.label}.`;
            await this.load();
        } catch (err) {
            if (!this.isConnected) return;
            this.error = err instanceof Error ? err.message : 'Undo failed';
        } finally {
            this.setBusy(source.id, false);
            if (this.isConnected) this.paint();
        }
    }

    private paint(): void {
        if (!this.root) return;
        this.root.replaceChildren();
        this.root.appendChild(node('h3', undefined, 'Sources'));
        this.root.appendChild(
            node(
                'p',
                undefined,
                'Publishers and outlets. Approved feeds run in the background; selected articles appear under Interests.',
            ),
        );
        const refresh = node('button', undefined, 'Refresh');
        refresh.type = 'button';
        refresh.disabled = this.loading;
        refresh.addEventListener('click', () => void this.load());
        this.root.appendChild(refresh);
        if (this.loading) this.root.appendChild(node('p', undefined, 'Loading…'));
        if (this.error) {
            const error = node('p', 'error', this.error);
            error.setAttribute('role', 'alert');
            this.root.appendChild(error);
        }
        if (this.notice) {
            const notice = node('p', 'notice', this.notice);
            notice.setAttribute('role', 'status');
            this.root.appendChild(notice);
        }
        this.root.appendChild(node('h4', undefined, `Your sources (${this.sources.length})`));
        for (const source of this.sources) this.root.appendChild(this.sourceRow(source));
    }

    private sourceRow(source: InterestSourceJson): HTMLElement {
        const row = node('div', 'source-row');
        row.appendChild(node('span', 'source-label', source.label));
        row.appendChild(node('span', 'source-status', this.statusOf(source)));
        if (source.host) row.appendChild(node('span', 'source-host', source.host));
        if (this.approvals.has(source.id)) {
            const undo = node('button', undefined, 'Undo approval');
            undo.type = 'button';
            undo.disabled = this.busy.has(source.id);
            undo.addEventListener('click', () => void this.undoSource(source));
            row.appendChild(undo);
        }
        if (!source.feedId) {
            const find = node('button', undefined, 'Find feeds');
            find.type = 'button';
            find.disabled = !source.resolved || this.busy.has(source.id);
            find.addEventListener('click', () => void this.findFeeds(source));
            row.appendChild(find);
            const candidates = this.candidateList(source);
            if (candidates) row.appendChild(candidates);
        }
        return row;
    }

    private candidateList(source: InterestSourceJson): HTMLElement | null {
        const feeds = this.candidates.get(source.id) ?? [];
        if (!feeds.length) return null;
        const box = node('div', 'candidates');
        for (const feed of feeds) {
            const label = node('label', 'candidate');
            const radio = node('input');
            radio.type = 'radio';
            radio.name = `source-${source.id}`;
            radio.checked = this.selected.get(source.id) === feed.url;
            radio.addEventListener('change', () => {
                this.selected = new Map(this.selected).set(source.id, feed.url);
                this.previews = new Map([...this.previews].filter(([id]) => id !== source.id));
                this.paint();
            });
            const copy = node('span');
            copy.appendChild(document.createTextNode(feed.title));
            const meta = node(
                'span',
                'candidate-meta',
                feed.type + (feed.recentTitles.length ? ` · ${feed.recentTitles.join(' · ')}` : ''),
            );
            copy.appendChild(meta);
            label.append(radio, copy);
            box.appendChild(label);
        }
        const actions = node('div', 'candidate-actions');
        if (this.previews.has(source.id))
            actions.appendChild(node('span', 'approval-preview', this.previews.get(source.id)?.reason ?? ''));
        const button = node('button', undefined, this.previews.has(source.id) ? 'Use this source' : 'Preview approval');
        button.type = 'button';
        button.disabled = this.busy.has(source.id) || !this.selected.has(source.id);
        button.addEventListener(
            'click',
            () => void (this.previews.has(source.id) ? this.approveSource(source) : this.previewSource(source)),
        );
        actions.appendChild(button);
        box.appendChild(actions);
        return box;
    }
}

customElements.define('sources-settings', SourcesSettings);

declare global {
    interface HTMLElementTagNameMap {
        'sources-settings': SourcesSettings;
    }
}
