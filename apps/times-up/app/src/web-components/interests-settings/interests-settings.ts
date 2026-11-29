import {
    fetchLane,
    fetchSourcePicks,
    fetchWirePicks,
    type LaneResult,
    type SourcePick,
    type WirePick,
} from '../../services/api-interests';
import { fetchArticleById } from '../../services/api';
import { safeHttpUrl } from '../../services/url';
import styles from './interests-settings.css?inline';
import './interest-editor';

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

export class InterestsSettings extends HTMLElement {
    private lane: LaneResult | null = null;
    private sourcePicks: SourcePick[] = [];
    private wirePicks: WirePick[] = [];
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
    }

    private async load(): Promise<void> {
        try {
            this.sourcePicks = await fetchSourcePicks();
            void this.loadWirePicks();
        } catch {
            if (!this.isConnected) return;
            this.status = 'Failed to load source picks.';
        }
        if (this.isConnected) this.paint();
    }

    private async loadWirePicks(): Promise<void> {
        try {
            this.wirePicks = await fetchWirePicks();
        } catch {
            this.wirePicks = [];
        }
        if (this.isConnected) this.paint();
    }

    private async loadLane(): Promise<void> {
        try {
            this.lane = await fetchLane();
        } catch {
            if (!this.isConnected) return;
            this.status = 'Failed to load promoted lane.';
        }
        if (this.isConnected) this.paint();
    }

    private async openArticle(articleId: string, failure: string): Promise<void> {
        try {
            const article = await fetchArticleById(articleId);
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
