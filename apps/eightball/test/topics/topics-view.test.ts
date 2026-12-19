import '../setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/topics-view/topics-view';
import type { SiloTopicSignal, StarterTopic } from '../../src/services/canonical/silo-topics';
import { settle, shadow } from '../helpers';

const TOPIC: StarterTopic = {
    topicKey: 'word:ocean',
    label: 'Ocean',
    articleCount: 3,
    sourceCount: 2,
    sampleTitles: ['One', 'Two', 'Three', 'Four'],
    importance: 5,
};

const MAX_SAMPLE_TITLES = 3;

const SIGNAL: SiloTopicSignal = {
    topicKey: 'word:ocean',
    label: 'Ocean',
    volume: 'more',
    framing: 'supportive',
    handledAt: '2026-12-18T12:00:00Z',
    updatedAt: '2026-12-18T12:00:00Z',
};

function mountView(overrides: Record<string, unknown>): any {
    const view = document.createElement('eb-topics-view') as any;
    Object.assign(view, overrides);
    document.body.appendChild(view);
    return view;
}

describe('eb-topics-view', () => {
    it('renders starter cards with label, counts, and at most three titles', async () => {
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => [TOPIC],
            fetchSignals: async () => [],
        });
        await settle();
        await settle();
        expect(shadow(view, '.topic-label')?.textContent).to.equal('Ocean');
        expect(shadow(view, '.topic-counts')?.textContent).to.equal('3 articles · 2 sources');
        expect(view.shadowRoot?.querySelectorAll('.topic-title').length).to.equal(MAX_SAMPLE_TITLES);
        view.remove();
    });

    it('saves a volume and framing choice and moves the topic to handled', async () => {
        const calls: unknown[] = [];
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => [TOPIC],
            fetchSignals: async () => [],
            saveSignal: async (_token: string, input: unknown) => {
                calls.push(input);
                return SIGNAL;
            },
        });
        await settle();
        await settle();
        const select = shadow(view, '.topic-framing') as HTMLSelectElement;
        select.value = 'supportive';
        (shadow(view, '.topic-action[data-volume="more"]') as HTMLButtonElement).click();
        await settle();
        await settle();
        expect(calls[0]).to.deep.equal({
            topicKey: 'word:ocean',
            label: 'Ocean',
            volume: 'more',
            framing: 'supportive',
        });
        expect(view.shadowRoot?.querySelectorAll('.topic-card').length).to.equal(0);
        expect(view.shadowRoot?.querySelectorAll('.handled-row').length).to.equal(1);
        view.remove();
    });

    it('does not show a handled topic as active on load', async () => {
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => [TOPIC],
            fetchSignals: async () => [SIGNAL],
        });
        await settle();
        await settle();
        expect(view.shadowRoot?.querySelectorAll('.topic-card').length).to.equal(0);
        expect(view.shadowRoot?.querySelectorAll('.handled-row').length).to.equal(1);
        view.remove();
    });

    it('undoes a handled topic', async () => {
        const cleared: string[] = [];
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => [],
            fetchSignals: async () => [SIGNAL],
            clearSignal: async (_token: string, topicKey: string) => {
                cleared.push(topicKey);
                return true;
            },
        });
        await settle();
        await settle();
        expect(view.shadowRoot?.querySelectorAll('.handled-row').length).to.equal(1);
        (shadow(view, '.topics-handled .topic-action') as HTMLButtonElement).click();
        await settle();
        await settle();
        expect(cleared).to.deep.equal(['word:ocean']);
        expect(view.shadowRoot?.querySelectorAll('.handled-row').length).to.equal(0);
        view.remove();
    });

    it('regenerates by fetching starter topics again', async () => {
        let calls = 0;
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => {
                calls++;
                return [TOPIC];
            },
            fetchSignals: async () => [],
        });
        await settle();
        await settle();
        const button = shadow(view, '.topics-regenerate') as HTMLButtonElement;
        button.click();
        await settle();
        await settle();
        expect(calls).to.equal(2);
        view.remove();
    });

    it('disables actions when signed out and shows the sign-in hint', async () => {
        const view = mountView({
            fetchToken: async () => null,
            fetchStarter: async () => [TOPIC],
        });
        await settle();
        await settle();
        expect(shadow(view, '.topics-hint')?.textContent).to.contain('Sign in');
        expect((shadow(view, '.topic-action') as HTMLButtonElement).disabled).to.equal(true);
        view.remove();
    });

    it('recovers from a throwing starter fetch', async () => {
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => {
                throw new Error('offline');
            },
            fetchSignals: async () => [],
        });
        await settle();
        await settle();
        expect(shadow(view, '.topics-error')?.textContent).to.contain('Could not load');
        expect((shadow(view, '.topics-regenerate') as HTMLButtonElement).disabled).to.equal(false);
        view.remove();
    });

    it('reports a throwing save without losing the card', async () => {
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => [TOPIC],
            fetchSignals: async () => [],
            saveSignal: async () => {
                throw new Error('offline');
            },
        });
        await settle();
        await settle();
        (shadow(view, '.topic-action[data-volume="more"]') as HTMLButtonElement).click();
        await settle();
        await settle();
        expect(shadow(view, '.topics-error')?.textContent).to.contain('Could not save');
        expect(view.shadowRoot?.querySelectorAll('.topic-card').length).to.equal(1);
        view.remove();
    });

    it('reports a throwing undo without losing the handled row', async () => {
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => [],
            fetchSignals: async () => [SIGNAL],
            clearSignal: async () => {
                throw new Error('offline');
            },
        });
        await settle();
        await settle();
        (shadow(view, '.topics-handled .topic-action') as HTMLButtonElement).click();
        await settle();
        await settle();
        expect(shadow(view, '.topics-error')?.textContent).to.contain('Could not undo');
        expect(view.shadowRoot?.querySelectorAll('.handled-row').length).to.equal(1);
        view.remove();
    });

    it('ignores a stale save that resolves after regenerate', async () => {
        let finishSave: (value: SiloTopicSignal | null) => void = () => {};
        const pendingSave = new Promise<SiloTopicSignal | null>((resolve) => {
            finishSave = resolve;
        });
        const freshTopic: StarterTopic = { ...TOPIC, topicKey: 'word:forest', label: 'Forest' };
        let starterCalls = 0;
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => {
                starterCalls++;
                return starterCalls === 1 ? [TOPIC] : [freshTopic];
            },
            fetchSignals: async () => [],
            saveSignal: async () => pendingSave,
        });
        await settle();
        await settle();
        (shadow(view, '.topic-action[data-volume="more"]') as HTMLButtonElement).click();
        await settle();
        (shadow(view, '.topics-regenerate') as HTMLButtonElement).click();
        await settle();
        await settle();
        finishSave(SIGNAL);
        await settle();
        await settle();
        expect(shadow(view, '.topic-label')?.textContent).to.equal('Forest');
        expect(view.shadowRoot?.querySelectorAll('.handled-row').length).to.equal(0);
        view.remove();
    });

    it('ignores a stale undo that resolves after regenerate', async () => {
        let finishClear: (value: boolean) => void = () => {};
        const pendingClear = new Promise<boolean>((resolve) => {
            finishClear = resolve;
        });
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => [TOPIC],
            fetchSignals: async () => [SIGNAL],
            clearSignal: async () => pendingClear,
        });
        await settle();
        await settle();
        (shadow(view, '.topics-handled .topic-action') as HTMLButtonElement).click();
        await settle();
        (shadow(view, '.topics-regenerate') as HTMLButtonElement).click();
        await settle();
        await settle();
        finishClear(true);
        await settle();
        await settle();
        expect(view.shadowRoot?.querySelectorAll('.handled-row').length).to.equal(1);
        view.remove();
    });

    it('reports a failed save without losing the card', async () => {
        const view = mountView({
            fetchToken: async () => 'tok',
            fetchStarter: async () => [TOPIC],
            fetchSignals: async () => [],
            saveSignal: async () => null,
        });
        await settle();
        await settle();
        (shadow(view, '.topic-action[data-volume="more"]') as HTMLButtonElement).click();
        await settle();
        await settle();
        expect(shadow(view, '.topics-error')?.textContent).to.contain('Could not save');
        expect(view.shadowRoot?.querySelectorAll('.topic-card').length).to.equal(1);
        view.remove();
    });
});
