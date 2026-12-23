import type { ArgumentSide } from '../../../../packages/ai/critique-prompt';

/** What the critique panel is showing: the critique itself or one side. */
export type CritiqueMode = 'critique' | ArgumentSide;

const MODES: readonly CritiqueMode[] = ['critique', 'for', 'against'];

const MODE_LABELS: Readonly<Record<CritiqueMode, string>> = {
    critique: 'Critique',
    for: 'Arguments for',
    against: 'Arguments against',
};

const MODE_TITLES: Readonly<Record<CritiqueMode, string>> = {
    critique: 'Critique',
    for: 'Arguments for',
    against: 'Arguments against',
};

export interface CritiqueSectionHost {
    critiqueOpen: boolean;
    critiqueLoading: boolean;
    critiqueMode: CritiqueMode | null;
    critiqueText: string | null;
    critiqueError: string | null;
    onCritique(mode: CritiqueMode): Promise<void>;
    closeCritique(): void;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
    const node = document.createElement('button');
    node.type = 'button';
    // Match the view's base button styling (and its disabled affordance).
    node.className = 'btn';
    node.textContent = label;
    node.addEventListener('click', onClick);
    return node;
}

function renderPanel(host: CritiqueSectionHost, mode: CritiqueMode): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'critique-panel';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', MODE_TITLES[mode]);

    const head = document.createElement('div');
    head.className = 'critique-head';
    const heading = document.createElement('h3');
    heading.textContent = MODE_TITLES[mode];
    head.appendChild(heading);
    const dismiss = button('Dismiss', () => host.closeCritique());
    dismiss.setAttribute('aria-label', 'Dismiss ' + MODE_TITLES[mode]);
    head.appendChild(dismiss);
    panel.appendChild(head);

    if (host.critiqueLoading) {
        const loading = document.createElement('p');
        loading.className = 'critique-loading';
        loading.setAttribute('role', 'status');
        loading.textContent = 'Thinking…';
        panel.appendChild(loading);
        return panel;
    }
    if (host.critiqueError) {
        const error = document.createElement('p');
        error.className = 'critique-error';
        error.setAttribute('role', 'alert');
        error.textContent = host.critiqueError;
        panel.appendChild(error);
        return panel;
    }
    if (host.critiqueText) {
        const text = document.createElement('div');
        text.className = 'critique-text';
        text.textContent = host.critiqueText;
        panel.appendChild(text);
    }
    return panel;
}

/**
 * Bottom-of-article critique actions. Arguments for and against reuse the
 * same panel, so only one model answer is on screen at a time.
 */
export function renderCritiqueSection(host: CritiqueSectionHost): Node[] {
    const section = document.createElement('section');
    section.className = 'critique';
    section.setAttribute('aria-label', 'Article critique');

    const actions = document.createElement('div');
    actions.className = 'critique-actions';
    for (const mode of MODES) {
        const action = button(MODE_LABELS[mode], () => void host.onCritique(mode));
        action.disabled = host.critiqueLoading;
        if (host.critiqueOpen && host.critiqueMode === mode) action.classList.add('active');
        actions.appendChild(action);
    }
    section.appendChild(actions);

    if (host.critiqueOpen && host.critiqueMode) section.appendChild(renderPanel(host, host.critiqueMode));
    return [section];
}
