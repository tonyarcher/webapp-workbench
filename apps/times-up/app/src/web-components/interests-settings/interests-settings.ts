import {
    type InterestAction,
    type InterestImportReport,
    type LaneResult,
    type SourcePick,
    type WirePick,
} from '../../services/api/system/api-interests';
import { safeHttpUrl } from '../../services/url';
import { describeInterestImport, parseInterestReport } from '../../services/interests/interest-report';
import { renderInterestReport } from './interest-report-view';
import styles from './interests-settings.css?inline';
import { articleDetailApi } from '../../services/api';
import './interest-editor';
import { interestsApi } from '../../services/api/system/api-interests';
import {
    loadKeywordPreferences,
    setKeywordPreference,
    type KeywordSpin,
    type KeywordVolume,
} from '../../services/storage/keyword-preferences';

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

function actionSummary(action: InterestAction): string {
    const timestamp = new Date(action.createdAt);
    const when = Number.isFinite(timestamp.getTime()) ? timestamp.toISOString() : 'unknown time';
    return `${action.kind} · ${action.state} · ${action.processed}/${action.total} · ${action.durationMs}ms · ${when}`;
}

export class InterestsSettings extends HTMLElement {
    private lane: LaneResult | null = null;
    private sourcePicks: SourcePick[] = [];
    private wirePicks: WirePick[] = [];
    private report: InterestImportReport | null = null;
    private actions: InterestAction[] = [];
    private reportBusy = false;
    private status = '';
    private root: HTMLDivElement | null = null;

    connectedCallback(): void {
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        const root = node('div');
        shadow.append(style, root);
        this.root = root;
        void this.load();
        void this.loadLane();
        void this.loadReport();
        void this.loadActions();
    }

    private async load(): Promise<void> {
        try {
            this.sourcePicks = await interestsApi.sourcePicks();
            void this.loadWirePicks();
        } catch {
            if (!this.isConnected) return;
            this.status = 'Failed to load source picks.';
        }
        if (this.isConnected) this.paint();
    }

    private async loadWirePicks(): Promise<void> {
        try {
            this.wirePicks = await interestsApi.wirePicks();
        } catch {
            this.wirePicks = [];
        }
        if (this.isConnected) this.paint();
    }

    private async loadLane(): Promise<void> {
        try {
            this.lane = await interestsApi.lane();
        } catch {
            if (!this.isConnected) return;
            this.status = 'Failed to load promoted lane.';
        }
        if (this.isConnected) this.paint();
    }

    private async openArticle(articleId: string, failure: string): Promise<void> {
        try {
            const article = await articleDetailApi.byId(articleId);
            if (!this.isConnected) return;
            this.dispatchEvent(
                new CustomEvent('open-article', {
                    detail: { article, index: 0, items: [article] },
                    bubbles: true,
                    composed: true,
                }),
            );
        } catch {
            if (!this.isConnected) return;
            this.status = failure;
            this.paint();
        }
    }

    private async loadActions(): Promise<void> {
        try {
            const actions = await interestsApi.actions();
            if (!this.isConnected) return;
            this.actions = actions;
        } catch {
            this.actions = [];
        }
        if (this.isConnected) this.paint();
    }

    private async loadReport(): Promise<void> {
        try {
            const report = await interestsApi.report();
            if (!this.isConnected) return;
            this.report = report;
        } catch {
            if (!this.isConnected) return;
            this.status = 'Failed to load import report.';
        }
        this.paint();
    }

    private async downloadReport(format: 'json' | 'text'): Promise<void> {
        if (this.reportBusy) return;
        this.reportBusy = true;
        this.paint();
        try {
            const body =
                format === 'json'
                    ? JSON.stringify(await interestsApi.report(), null, 2)
                    : await interestsApi.reportText();
            if (!this.isConnected) return;
            const blob = new Blob([body], { type: format === 'json' ? 'application/json' : 'text/plain' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = format === 'json' ? 'times-up-interests.json' : 'times-up-interests.txt';
            anchor.click();
            URL.revokeObjectURL(url);
            this.status = `Exported ${anchor.download}`;
        } catch (err) {
            if (this.isConnected) this.status = err instanceof Error ? err.message : 'Report export failed';
        } finally {
            this.reportBusy = false;
            if (this.isConnected) this.paint();
        }
    }

    private async importReportFile(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) return;
        if (this.reportBusy) {
            input.value = '';
            return;
        }
        this.reportBusy = true;
        this.status = '';
        this.paint();
        try {
            const report = parseInterestReport(await file.text());
            if (!report) throw new Error('Invalid interest report');
            const imported = await interestsApi.importReport(report);
            if (!this.isConnected) return;
            this.status = describeInterestImport(imported);
            await this.loadReport();
        } catch (err) {
            if (this.isConnected) this.status = err instanceof Error ? err.message : 'Report import failed';
        } finally {
            input.value = '';
            this.reportBusy = false;
            if (this.isConnected) this.paint();
        }
    }

    private paint(): void {
        if (!this.root) return;
        this.root.replaceChildren();
        this.root.appendChild(node('h3', undefined, 'Interests'));
        this.root.appendChild(
            node(
                'p',
                undefined,
                'Weighted topics and entities used for ranking. Selected source and wire stories appear below.',
            ),
        );
        if (this.status) {
            const status = node('p', 'status', this.status);
            status.setAttribute('role', 'status');
            this.root.appendChild(status);
        }
        const reportActions = node('div', 'report-actions');
        const json = node('button', undefined, 'Download report JSON');
        json.type = 'button';
        json.disabled = this.reportBusy;
        json.addEventListener('click', () => void this.downloadReport('json'));
        const text = node('button', undefined, 'Download report text');
        text.type = 'button';
        text.disabled = this.reportBusy;
        text.addEventListener('click', () => void this.downloadReport('text'));
        const importLabel = node('label', undefined, 'Import report');
        const importInput = node('input');
        importInput.type = 'file';
        importInput.accept = '.json,.txt,application/json,text/plain';
        importInput.disabled = this.reportBusy;
        importInput.addEventListener('change', (event) => void this.importReportFile(event));
        importLabel.appendChild(importInput);
        reportActions.append(json, text, importLabel);
        this.root.appendChild(reportActions);
        if (this.report) {
            this.root.appendChild(node('h4', undefined, 'Import report'));
            const preview = node('div', 'report-preview');
            preview.tabIndex = 0;
            preview.appendChild(renderInterestReport(this.ownerDocument, this.report));
            this.root.appendChild(preview);
        }
        this.root.appendChild(node('h4', undefined, 'Recent safety runs'));
        const actions = node('ul', 'action-log');
        for (const action of this.actions) actions.appendChild(node('li', undefined, actionSummary(action)));
        if (!this.actions.length) actions.appendChild(node('li', undefined, 'No resolution or promotion runs yet.'));
        this.root.appendChild(actions);
        this.root.appendChild(document.createElement('interest-editor'));
        this.root.appendChild(node('h4', undefined, `From your sources (${this.sourcePicks.length})`));
        for (const pick of this.sourcePicks) this.root.appendChild(this.pickButton(pick));
        this.root.appendChild(node('h4', undefined, `From the wire (${this.wirePicks.length})`));
        for (const pick of this.wirePicks) {
            const url = safeHttpUrl(pick.url);
            if (!url) continue;
            const link = node('a', 'wire-pick');
            link.href = url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.append(
                node('span', undefined, pick.title),
                node('span', 'reason', `${pick.source} · ${pick.interest}`),
            );
            this.root.appendChild(link);
        }
        if (this.lane) {
            this.root.appendChild(node('h4', undefined, `Promoted today (${this.lane.rows.length})`));
            for (const row of this.lane.rows) {
                const button = node('button', 'source-pick');
                button.type = 'button';
                button.append(node('span', undefined, row.title), node('span', 'reason', row.reason));
                button.addEventListener(
                    'click',
                    () => void this.openArticle(row.articleId, 'This promoted article is no longer available.'),
                );
                this.root.appendChild(button);
            }
        }
        this.paintKeywordRadar();
    }

    private paintKeywordRadar(): void {
        if (!this.root) return;
        const prefs = loadKeywordPreferences();
        const prefMap = new Map(prefs.map((p) => [p.key, p]));
        const candidates = this.keywordCandidates();
        this.root.appendChild(node('h4', undefined, `Keyword radar (${candidates.length})`));
        this.root.appendChild(
            node(
                'p',
                undefined,
                'Keywords to consider. Choose more/less and the spin you prefer (positive, balanced, negative).',
            ),
        );
        const list = node('div', 'keyword-radar');
        for (const key of candidates) {
            const row = node('div', 'keyword-row');
            row.append(node('span', 'keyword-key', key));
            const controls = node('div', 'keyword-controls');
            const volume = node('select') as HTMLSelectElement;
            for (const option of ['more', 'less', 'mute'] as const) {
                const item = node('option', undefined, option);
                item.value = option;
                if ((prefMap.get(key)?.volume ?? 'more') === option) item.selected = true;
                volume.appendChild(item);
            }
            volume.addEventListener('change', () => {
                setKeywordPreference(key, { volume: volume.value as KeywordVolume });
                this.paint();
            });
            const spin = node('select') as HTMLSelectElement;
            for (const option of ['any', 'positive', 'balanced', 'negative'] as const) {
                const item = node('option', undefined, option);
                item.value = option;
                if ((prefMap.get(key)?.spin ?? 'any') === option) item.selected = true;
                spin.appendChild(item);
            }
            spin.addEventListener('change', () => {
                setKeywordPreference(key, { spin: spin.value as KeywordSpin });
                this.paint();
            });
            controls.append(volume, spin);
            row.appendChild(controls);
            list.appendChild(row);
        }
        if (!candidates.length) list.appendChild(node('p', undefined, 'No keyword candidates yet.'));
        this.root.appendChild(list);
    }

    private keywordCandidates(): string[] {
        const counts = new Map<string, number>();
        const add = (raw: string | undefined | null) => {
            const key = raw?.trim().toLowerCase();
            if (!key) return;
            counts.set(key, (counts.get(key) ?? 0) + 1);
        };
        for (const pick of this.wirePicks) add(pick.interest);
        const minKeywordLength = 4;
        for (const pick of this.sourcePicks) {
            for (const part of pick.sourceLabel.split(/[^\p{L}\p{N}]+/u)) {
                if (part.length >= minKeywordLength) add(part);
            }
        }
        const prefs = new Map(loadKeywordPreferences().map((p) => [p.key, p]));
        const maxCandidates = 40;
        const moreRank = 2;
        const lessRank = 1;
        const muteRank = 0;
        const volumeRank = (key: string): number => {
            const volume = prefs.get(key)?.volume ?? 'more';
            if (volume === 'more') return moreRank;
            if (volume === 'less') return lessRank;
            return muteRank;
        };
        return [...counts.entries()]
            .sort((a, b) => volumeRank(b[0]) - volumeRank(a[0]) || b[1] - a[1] || a[0].localeCompare(b[0]))
            .slice(0, maxCandidates)
            .map(([key]) => key);
    }

    private pickButton(pick: SourcePick): HTMLButtonElement {
        const button = node('button', 'source-pick');
        button.type = 'button';
        button.append(node('span', undefined, pick.title), node('span', 'reason', pick.sourceLabel));
        button.addEventListener(
            'click',
            () => void this.openArticle(pick.articleId, 'This source article is no longer available.'),
        );
        return button;
    }
}

customElements.define('interests-settings', InterestsSettings);

declare global {
    interface HTMLElementTagNameMap {
        'interests-settings': InterestsSettings;
    }
}
