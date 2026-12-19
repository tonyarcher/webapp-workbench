import {
    clearTopicSignal,
    fetchStarterTopics,
    fetchTopicSignals,
    markTopicSignalsChanged,
    saveTopicSignal,
    siloBase,
    type SiloTopicSignal,
    type StarterTopic,
    type TopicFraming,
    type TopicSignalWrite,
    type TopicVolume,
} from '../../services/canonical/silo-topics';
import { browserWorkbenchDeps, getWorkbenchAccessToken } from '../../services/workbench/workbench-auth';
import { append, element as make, VanillaElement } from '../vanilla-element';
import { renderHandledRow, renderTopicCard, type TopicCardActions } from './topics-view-cards';
import styles from './topics-view.css?inline';

const REGENERATE_LABEL = 'Regenerate';

export class TopicsView extends VanillaElement {
    static override styles = { cssText: styles };

    /** Test seams; defaults call Silo and the browser workbench session. */
    fetchToken: (() => Promise<string | null>) | null = null;
    fetchStarter: ((token: string) => Promise<StarterTopic[]>) | null = null;
    fetchSignals: ((token: string) => Promise<SiloTopicSignal[]>) | null = null;
    saveSignal: ((token: string, input: TopicSignalWrite) => Promise<SiloTopicSignal | null>) | null = null;
    clearSignal: ((token: string, topicKey: string) => Promise<boolean>) | null = null;

    private active: StarterTopic[] = [];
    private handled: SiloTopicSignal[] = [];
    private signedIn = false;
    private loading = false;
    private error = '';
    private started = false;
    private generation = 0;
    private rendered = false;
    private root!: HTMLDivElement;
    private hintEl!: HTMLParagraphElement;
    private errorEl!: HTMLParagraphElement;
    private activeEl!: HTMLDivElement;
    private handledEl!: HTMLDivElement;
    private regenerateEl!: HTMLButtonElement;

    override connectedCallback(): void {
        super.connectedCallback();
        if (!this.started) {
            this.started = true;
            void this.load();
        }
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        this.generation++;
        this.started = false;
        this.loading = false;
    }

    private async token(): Promise<string | null> {
        if (this.fetchToken) return this.fetchToken();
        return getWorkbenchAccessToken(browserWorkbenchDeps()).catch(() => null);
    }

    private async load(): Promise<void> {
        const generation = ++this.generation;
        this.loading = true;
        this.error = '';
        this.requestUpdate('loading', null);
        try {
            const tokenValue = await this.token().catch(() => null);
            if (generation !== this.generation || !this.isConnected) return;
            this.signedIn = !!tokenValue;
            const token = tokenValue ?? '';
            const base = siloBase();
            const [topics, signals] = await Promise.all([
                this.fetchStarter ? this.fetchStarter(token) : fetchStarterTopics(base, token),
                this.signedIn
                    ? this.fetchSignals
                        ? this.fetchSignals(token)
                        : fetchTopicSignals(base, token)
                    : Promise.resolve([]),
            ]);
            if (generation !== this.generation || !this.isConnected) return;
            const handledKeys = new Set(signals.map((signal) => signal.topicKey));
            this.active = topics.filter((topic) => !handledKeys.has(topic.topicKey));
            this.handled = signals;
        } catch {
            if (generation !== this.generation || !this.isConnected) return;
            this.error = 'Could not load topics. Try again.';
        } finally {
            if (generation === this.generation && this.isConnected) {
                this.loading = false;
                this.requestUpdate('loaded', null);
            }
        }
    }

    private readonly actions: TopicCardActions = {
        canSave: false,
        save: (topic, volume, framing) => void this.saveTopic(topic, volume, framing),
        clear: (topicKey) => void this.undoTopic(topicKey),
    };

    private async saveTopic(topic: StarterTopic, volume: TopicVolume, framing: TopicFraming): Promise<void> {
        if (!this.signedIn) return;
        const generation = this.generation;
        const token = (await this.token().catch(() => null)) ?? '';
        if (generation !== this.generation || !this.isConnected) return;
        if (!token) {
            this.error = 'Sign in to save topic choices.';
            this.requestUpdate('save-auth', null);
            return;
        }
        const input: TopicSignalWrite = { topicKey: topic.topicKey, label: topic.label, volume, framing };
        const base = siloBase();
        const saved = await (this.saveSignal
            ? this.saveSignal(token, input)
            : saveTopicSignal(base, token, input)
        ).catch(() => null);
        if (generation !== this.generation || !this.isConnected) return;
        if (!saved) {
            this.error = 'Could not save that topic choice. Try again.';
            this.requestUpdate('save-error', null);
            return;
        }
        this.error = '';
        markTopicSignalsChanged();
        this.active = this.active.filter((item) => item.topicKey !== topic.topicKey);
        this.handled = [saved, ...this.handled.filter((item) => item.topicKey !== saved.topicKey)];
        this.requestUpdate('saved', null);
    }

    private async undoTopic(topicKey: string): Promise<void> {
        if (!this.signedIn) return;
        const generation = this.generation;
        const token = (await this.token().catch(() => null)) ?? '';
        if (generation !== this.generation || !this.isConnected) return;
        if (!token) {
            this.error = 'Sign in to undo topic choices.';
            this.requestUpdate('undo-auth', null);
            return;
        }
        const base = siloBase();
        const cleared = await (this.clearSignal
            ? this.clearSignal(token, topicKey)
            : clearTopicSignal(base, token, topicKey)
        ).catch(() => false);
        if (generation !== this.generation || !this.isConnected) return;
        if (!cleared) {
            this.error = 'Could not undo that topic choice. Try again.';
            this.requestUpdate('undo-error', null);
            return;
        }
        this.error = '';
        markTopicSignalsChanged();
        this.handled = this.handled.filter((item) => item.topicKey !== topicKey);
        this.requestUpdate('undone', null);
    }

    private renderActive(): void {
        this.activeEl.replaceChildren();
        if (this.loading && this.active.length === 0) {
            this.activeEl.appendChild(make('p', 'topics-empty', 'Loading topics…'));
            return;
        }
        if (!this.loading && this.active.length === 0) {
            this.activeEl.appendChild(make('p', 'topics-empty', 'No topics left. Check handled topics or regenerate.'));
            return;
        }
        for (const topic of this.active) this.activeEl.appendChild(renderTopicCard(topic, this.actions));
    }

    private renderHandled(): void {
        this.handledEl.replaceChildren();
        if (this.handled.length === 0) {
            this.handledEl.appendChild(make('p', 'topics-empty', 'No handled topics yet.'));
            return;
        }
        for (const signal of this.handled) this.handledEl.appendChild(renderHandledRow(signal, this.actions));
    }

    override render(): void {
        this.actions.canSave = this.signedIn;
        if (!this.rendered) {
            this.root = make('div', 'topics-page');
            const header = make('div', 'topics-header');
            const title = make('h1', 'topics-title', 'Topics');
            this.regenerateEl = make('button', 'topics-regenerate', REGENERATE_LABEL);
            this.regenerateEl.type = 'button';
            this.regenerateEl.addEventListener('click', () => void this.load());
            append(header, title, this.regenerateEl);
            this.hintEl = make('p', 'topics-hint', '');
            this.errorEl = make('p', 'topics-error', '');
            this.activeEl = make('div', 'topics-active');
            const handledSection = make('section', 'topics-handled');
            append(
                handledSection,
                make('h2', 'topics-handled-title', 'Handled'),
                (this.handledEl = make('div', 'topics-handled-list')),
            );
            append(this.root, header, this.hintEl, this.errorEl, this.activeEl, handledSection);
            this.setContent(this.root);
            this.rendered = true;
        }
        this.hintEl.textContent = this.signedIn
            ? 'Pick how much of each topic you want and how it should be framed.'
            : 'Sign in to save topic choices. Showing public starter topics.';
        this.errorEl.textContent = this.error;
        this.regenerateEl.disabled = this.loading;
        this.renderActive();
        this.renderHandled();
    }
}

customElements.define('eb-topics-view', TopicsView);

declare global {
    interface HTMLElementTagNameMap {
        'eb-topics-view': TopicsView;
    }
}
