import type { SiloTopicSignal, StarterTopic, TopicFraming, TopicVolume } from '../../services/canonical/silo-topics';
import { append, element as make } from '../vanilla-element';

export interface TopicCardActions {
    canSave: boolean;
    save: (topic: StarterTopic, volume: TopicVolume, framing: TopicFraming) => void;
    clear: (topicKey: string) => void;
}

const VOLUME_ACTIONS: ReadonlyArray<{ volume: TopicVolume; label: string }> = [
    { volume: 'less', label: 'See less' },
    { volume: 'neutral', label: 'Neutral' },
    { volume: 'more', label: 'More' },
    { volume: 'mute', label: 'Mute' },
];

const MAX_SAMPLE_TITLES = 3;

const FRAMING_OPTIONS: ReadonlyArray<{ value: TopicFraming; label: string }> = [
    { value: 'any', label: 'Any framing' },
    { value: 'supportive', label: 'Supportive' },
    { value: 'balanced', label: 'Balanced' },
    { value: 'opposing', label: 'Opposing' },
];

function titleCase(value: string): string {
    return value.charAt(0).toUpperCase() + value.slice(1);
}

function renderTitles(topic: StarterTopic): HTMLElement {
    const list = make('ul', 'topic-titles');
    for (const title of topic.sampleTitles.slice(0, MAX_SAMPLE_TITLES)) {
        append(list, make('li', 'topic-title', title));
    }
    return list;
}

function renderFraming(label: string): HTMLSelectElement {
    const select = make('select', 'topic-framing');
    select.setAttribute('aria-label', `Framing for ${label}`);
    for (const option of FRAMING_OPTIONS) {
        const node = make('option', null, option.label);
        node.value = option.value;
        select.appendChild(node);
    }
    return select;
}

function renderVolumeButtons(label: string): [HTMLElement, HTMLButtonElement[]] {
    const group = make('div', 'topic-volumes');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', `Volume for ${label}`);
    const buttons: HTMLButtonElement[] = [];
    for (const action of VOLUME_ACTIONS) {
        const button = make('button', 'topic-action', action.label);
        button.type = 'button';
        button.dataset['volume'] = action.volume;
        buttons.push(button);
        group.appendChild(button);
    }
    return [group, buttons];
}

export function renderTopicCard(topic: StarterTopic, actions: TopicCardActions): HTMLElement {
    const card = make('article', 'topic-card');
    card.dataset['topicKey'] = topic.topicKey;
    const counts = `${topic.articleCount} articles · ${topic.sourceCount} sources`;
    append(card, make('h2', 'topic-label', topic.label), make('p', 'topic-counts', counts), renderTitles(topic));
    const controls = make('div', 'topic-controls');
    const select = renderFraming(topic.label);
    const [group, buttons] = renderVolumeButtons(topic.label);
    select.disabled = !actions.canSave;
    for (const button of buttons) {
        button.disabled = !actions.canSave;
        button.addEventListener('click', () =>
            actions.save(topic, button.dataset['volume'] as TopicVolume, select.value as TopicFraming),
        );
    }
    append(controls, select, group);
    card.appendChild(controls);
    return card;
}

export function renderHandledRow(signal: SiloTopicSignal, actions: TopicCardActions): HTMLElement {
    const row = make('div', 'handled-row');
    row.dataset['topicKey'] = signal.topicKey;
    const text = make('div', 'handled-text');
    append(
        text,
        make('span', 'handled-label', signal.label),
        make('span', 'handled-meta', `${titleCase(signal.volume)} · ${titleCase(signal.framing)}`),
    );
    const undo = make('button', 'topic-action', 'Undo');
    undo.type = 'button';
    undo.disabled = !actions.canSave;
    undo.addEventListener('click', () => actions.clear(signal.topicKey));
    append(row, text, undo);
    return row;
}
