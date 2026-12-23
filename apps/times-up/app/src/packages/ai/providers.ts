import { getScopedItem, setScopedItem } from '../../services/account-scope';
import { aiApi } from '../../services/api';
import { aiAvailability, aiStatusMessage, runAiPrompt, serverSummaryAvailable } from './ai';
import { SUMMARY_SYSTEM_PROMPT, summaryPrompt, type SummaryLength } from './summary-prompt';

export type AiProviderId = 'chrome' | 'server';

/**
 * What the user wants, kept structured rather than pre-flattened to a prompt:
 * the server endpoint has its own title/length handling, and only the
 * on-device provider should turn the task into a prompt.
 */
export type AiTask =
    | { kind: 'summarize'; title: string; body: string; length: SummaryLength }
    | { kind: 'prompt'; prompt: string; system?: string };

export interface AiProvider {
    id: AiProviderId;
    label: string;
    enabled(): Promise<boolean>;
    available(): Promise<boolean>;
    complete(task: AiTask): Promise<string>;
}

export interface AiProviderStatus {
    id: AiProviderId;
    label: string;
    enabled: boolean;
    available: boolean;
}

/** Chrome first, server last: on-device AI is the primary provider. */
export const AI_PROVIDER_ORDER: readonly AiProviderId[] = ['chrome', 'server'];

const PROVIDERS_KEY = 'times-up:ai-providers';

const PROVIDER_DEFAULTS: Readonly<Record<AiProviderId, boolean>> = {
    chrome: true,
    // The server model is parked on purpose: Chrome's on-device model is the
    // primary provider, and the server stays opt-in as the last resort.
    server: false,
};

function defaultFlags(): Record<AiProviderId, boolean> {
    return { ...PROVIDER_DEFAULTS };
}

/**
 * Reads the persisted enable flags. A missing, malformed, or partially written
 * value falls back to the defaults per provider, so a bad entry never turns an
 * unintended provider on.
 */
export function loadProviderFlags(): Record<AiProviderId, boolean> {
    const flags = defaultFlags();
    try {
        const raw = getScopedItem(PROVIDERS_KEY);
        if (!raw) return flags;
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return flags;
        const stored = parsed as Partial<Record<AiProviderId, unknown>>;
        for (const id of AI_PROVIDER_ORDER) {
            if (typeof stored[id] === 'boolean') flags[id] = stored[id];
        }
    } catch {
        // Malformed JSON or unavailable storage: keep the defaults.
    }
    return flags;
}

export function isProviderEnabled(id: AiProviderId): boolean {
    return loadProviderFlags()[id];
}

export function setProviderEnabled(id: AiProviderId, enabled: boolean): void {
    const flags = loadProviderFlags();
    flags[id] = enabled;
    setScopedItem(PROVIDERS_KEY, JSON.stringify(flags));
}

const chromeProvider: AiProvider = {
    id: 'chrome',
    label: 'On-device Chrome AI',
    enabled: async () => isProviderEnabled('chrome'),
    available: async () => (await aiAvailability()) === 'readily',
    complete: (task) =>
        task.kind === 'summarize'
            ? runAiPrompt(summaryPrompt(task.title, task.body, task.length), SUMMARY_SYSTEM_PROMPT)
            : runAiPrompt(task.prompt, task.system),
};

const serverProvider: AiProvider = {
    id: 'server',
    label: 'Server AI',
    enabled: async () => isProviderEnabled('server'),
    available: () => serverSummaryAvailable(),
    complete: async (task) => {
        // The server endpoint has no system field, so a generic task keeps its
        // instruction by folding it into the text.
        const prompt = task.kind === 'prompt' && task.system ? `${task.system}\n\n${task.prompt}` : undefined;
        const result =
            task.kind === 'summarize'
                ? await aiApi.summarize(task.title, task.body, task.length)
                : await aiApi.summarize(undefined, prompt ?? task.prompt);
        return result.summary;
    },
};

const PROVIDERS: Readonly<Record<AiProviderId, AiProvider>> = {
    chrome: chromeProvider,
    server: serverProvider,
};

export function providerById(id: AiProviderId): AiProvider {
    return PROVIDERS[id];
}

/** Enabled and available state for each provider, in priority order. */
export async function providerStatuses(): Promise<AiProviderStatus[]> {
    const statuses: AiProviderStatus[] = [];
    for (const id of AI_PROVIDER_ORDER) {
        const provider = PROVIDERS[id];
        const enabled = await provider.enabled();
        statuses.push({
            id,
            label: provider.label,
            enabled,
            available: enabled ? await provider.available() : false,
        });
    }
    return statuses;
}

/**
 * Runs a request on the first enabled, available provider that answers.
 * A provider that errors falls through to the next one; when none succeed the
 * error carries Chrome's availability/origin guidance so the user can act.
 */
export async function completeWithAi(task: AiTask): Promise<string> {
    for (const id of AI_PROVIDER_ORDER) {
        const provider = PROVIDERS[id];
        if (!(await provider.enabled())) continue;
        if (!(await provider.available())) continue;
        try {
            return await provider.complete(task);
        } catch {
            // Try the next provider in priority order.
        }
    }
    const status = await aiAvailability();
    const guidance = aiStatusMessage(status) || 'The on-device model was available but did not answer. Try again.';
    throw new Error(`No AI provider could complete this request. ${guidance}`);
}
