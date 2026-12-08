import { discoverApi } from '../../services/api';
import { addFeed } from '../../packages/data/mutations';
import type { SimilarFeedsResponse } from '../../packages/core/types';
import styles from './similar-feeds-view.css?inline';

const DEFAULT_RECOMMENDATIONS: SimilarFeedsResponse = {
    feedId: '',
    feedTitle: '',
    recommendations: [],
};

/** E2 similar feeds panel: co-read and topic-overlap recommendations with Subscribe. */
export class SimilarFeedsView extends HTMLElement {
    private feedId: string | null = null;
    private data: SimilarFeedsResponse = DEFAULT_RECOMMENDATIONS;
    private loading = false;
    private subscribed = new Set<string>();
    private failedFeedId: string | null = null;
    private generation = 0;
    private root: HTMLDivElement | null = null;

    connectedCallback(): void {
        if (!this.root) {
            const shadow = this.attachShadow({ mode: 'open' });
            const style = document.createElement('style');
            style.textContent = styles;
            shadow.appendChild(style);
            this.root = document.createElement('div');
            this.root.className = 'similar-feeds';
            this.root.setAttribute('role', 'dialog');
            this.root.setAttribute('aria-modal', 'true');
            this.root.setAttribute('aria-label', 'More like this feed');
            this.root.tabIndex = -1;
            shadow.appendChild(this.root);
        }
        if (this.feedId) void this.load(this.feedId);
        else this.paint();
    }

    disconnectedCallback(): void {
        this.generation += 1;
    }

    setFeed(feedId: string): void {
        if (this.feedId === feedId && this.failedFeedId !== feedId) return;
        this.feedId = feedId;
        this.subscribed = new Set();
        if (this.isConnected) void this.load(feedId);
    }

    private async load(feedId: string): Promise<void> {
        const gen = ++this.generation;
        this.loading = true;
        this.paint();
        try {
            const data = await discoverApi.similarFeeds(feedId);
            if (gen !== this.generation || !this.isConnected || this.feedId !== feedId) return;
            this.data = data;
            this.failedFeedId = null;
        } catch {
            if (gen === this.generation && this.isConnected) {
                this.data = DEFAULT_RECOMMENDATIONS;
                this.failedFeedId = feedId;
            }
        } finally {
            if (gen === this.generation && this.isConnected) {
                this.loading = false;
                this.paint();
            }
        }
    }

    private async subscribe(xmlUrl: string, feedId: string): Promise<void> {
        try {
            await addFeed(xmlUrl);
            this.subscribed.add(feedId);
        } catch {
            // Posting a recommendation the server rejects must not wedge the panel.
        }
        if (this.isConnected) this.paint();
    }

    private paint(): void {
        if (!this.root) return;
        this.root.replaceChildren();
        const head = document.createElement('div');
        head.className = 'head';
        const title = document.createElement('h2');
        title.textContent = this.data.feedTitle ? `More like ${this.data.feedTitle}` : 'More like this feed';
        const close = document.createElement('button');
        close.className = 'btn';
        close.textContent = 'Close';
        close.setAttribute('aria-label', 'Close similar feeds');
        close.addEventListener('click', () => this.dispatchEvent(new CustomEvent('close')));
        head.append(title, close);
        this.root.appendChild(head);
        const body = document.createElement('div');
        body.className = 'body';
        if (this.loading) {
            body.appendChild(text('p', 'empty', 'Finding similar feeds…'));
        } else if (!this.data.recommendations.length) {
            body.appendChild(
                text(
                    'p',
                    'empty',
                    'No similar feeds yet. Recommendations grow as more readers follow overlapping feeds.',
                ),
            );
        } else {
            const list = document.createElement('ul');
            list.className = 'results';
            for (const rec of this.data.recommendations) {
                const item = document.createElement('li');
                item.className = 'result';
                const name = text('span', 'result-title', rec.title);
                const reasons = text('span', 'result-reasons', rec.reasons.join(' · '));
                item.append(name, reasons);
                if (this.subscribed.has(rec.feedId)) {
                    item.appendChild(text('span', 'result-done', 'Subscribed'));
                } else {
                    const subscribe = document.createElement('button');
                    subscribe.className = 'btn subscribe';
                    subscribe.textContent = 'Subscribe';
                    subscribe.addEventListener('click', () => void this.subscribe(rec.xmlUrl, rec.feedId));
                    item.appendChild(subscribe);
                }
                list.appendChild(item);
            }
            body.appendChild(list);
        }
        this.root.appendChild(body);
        if (this.isConnected) this.root.focus();
    }
}

function text(tag: 'p' | 'span', className: string, value: string): HTMLElement {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = value;
    return node;
}

customElements.define('similar-feeds-view', SimilarFeedsView);

declare global {
    interface HTMLElementTagNameMap {
        'similar-feeds-view': SimilarFeedsView;
    }
}
