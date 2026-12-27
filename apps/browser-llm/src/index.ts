// Headless browser built-in LLM access: Chrome Prompt API (LanguageModel)
// and Firefox/older window.ai shapes. No DOM, no storage, no network calls.
export type BrowserAiStatus = 'readily' | 'after-download' | 'unsupported';

export interface AiSession {
    prompt(text: string): Promise<string> | ReadableStream;
    destroy(): void;
}

export interface AiCreator {
    capabilities?: () => Promise<{ available?: string }>;
    create: (opts?: {
        systemPrompt?: string;
        initialPrompts?: Array<{ role: string; content: string }>;
    }) => Promise<AiSession>;
}

export interface LanguageModelGlobal {
    availability?: () => Promise<string>;
    create: (opts?: { initialPrompts?: Array<{ role: string; content: string }> }) => Promise<AiSession>;
}

export type AiWindow = {
    LanguageModel?: LanguageModelGlobal;
    model?: AiCreator;
    ai?: {
        languageModel?: AiCreator;
        canCreateTextSession?: () => Promise<string>;
        createTextSession?: AiCreator['create'];
    };
};

/** Test seam: defaults to globalThis; tests inject a fake window. */
export type AiGlobalProvider = () => AiWindow;

const defaultGlobal: AiGlobalProvider = () => globalThis as unknown as AiWindow;

export function normalizeAvailability(value: string | undefined): BrowserAiStatus {
    if (value === 'readily' || value === 'available') return 'readily';
    if (value === 'after-download' || value === 'downloadable' || value === 'downloading') {
        return 'after-download';
    }
    return 'unsupported';
}

async function probeCapability(
    fn?: () => Promise<string | { available?: string } | undefined>,
): Promise<string | undefined> {
    if (!fn) return undefined;
    try {
        const result = await fn();
        return typeof result === 'string' ? result : result?.available;
    } catch {
        return undefined;
    }
}

/** Reports whether any built-in browser model is ready, downloading, or absent. */
export async function browserAiStatus(globals: AiGlobalProvider = defaultGlobal): Promise<BrowserAiStatus> {
    const win = globals();
    const lm = win.LanguageModel;
    const probes = [
        await probeCapability(lm?.availability),
        await probeCapability(win.model?.capabilities),
        await probeCapability(win.ai?.languageModel?.capabilities),
        await probeCapability(win.ai?.canCreateTextSession),
    ];
    let best: BrowserAiStatus = 'unsupported';
    for (const raw of probes) {
        if (!raw) continue;
        const status = normalizeAvailability(raw);
        if (status === 'readily') return 'readily';
        if (status === 'after-download') best = 'after-download';
    }
    return best;
}

async function createSession(win: AiWindow, systemPrompt?: string): Promise<AiSession | undefined> {
    const lm = win.LanguageModel;
    if (typeof lm?.create === 'function') {
        return lm.create(systemPrompt ? { initialPrompts: [{ role: 'system', content: systemPrompt }] } : undefined);
    }
    const opts = systemPrompt === undefined ? {} : { systemPrompt };
    if (win.model?.create) return win.model.create(opts);
    if (win.ai?.languageModel?.create) return win.ai.languageModel.create(opts);
    if (win.ai?.createTextSession) return win.ai.createTextSession(opts);
    return undefined;
}

async function readResult(result: string | ReadableStream): Promise<string> {
    if (typeof result === 'string') return result;
    const reader = result.getReader();
    const decoder = new TextDecoder();
    let out = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        out += decoder.decode(value, { stream: true });
    }
    return out + decoder.decode();
}

/**
 * Prompts the first available built-in browser model and destroys its session.
 * Throws when no model can be created.
 */
export async function runBrowserPrompt(
    prompt: string,
    systemPrompt?: string,
    globals: AiGlobalProvider = defaultGlobal,
): Promise<string> {
    const session = await createSession(globals(), systemPrompt);
    if (!session) throw new Error('no built-in language model available');
    try {
        return (await readResult(await session.prompt(prompt))).trim();
    } finally {
        try {
            session.destroy();
        } catch {
            // teardown is best-effort
        }
    }
}
