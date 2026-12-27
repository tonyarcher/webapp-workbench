// Smoke tests for browser-llm: `bun scripts/smoke.ts`.
import { browserAiStatus, normalizeAvailability, runBrowserPrompt } from '../src/index';
import type { AiWindow } from '../src/index';

function assert(cond: unknown, msg: string): void {
    if (!cond) throw new Error('FAIL: ' + msg);
}

const globals = (win: AiWindow) => () => win;

void (async () => {
    assert(normalizeAvailability('readily') === 'readily', 'readily maps');
    assert(normalizeAvailability('available') === 'readily', 'available maps');
    assert(normalizeAvailability('downloadable') === 'after-download', 'downloadable maps');
    assert(normalizeAvailability('no') === 'unsupported', 'no maps');

    assert((await browserAiStatus(globals({}))) === 'unsupported', 'no globals is unsupported');

    const chromeWin: AiWindow = {
        LanguageModel: {
            availability: async () => 'readily',
            create: async (opts) => {
                assert(opts?.initialPrompts?.[0]?.role === 'system', 'Chrome receives system prompt');
                return { prompt: async () => 'chrome verse', destroy: () => {} };
            },
        },
    };
    assert((await browserAiStatus(globals(chromeWin))) === 'readily', 'Chrome LanguageModel detected');
    assert((await runBrowserPrompt('hi', 'be mean', globals(chromeWin))) === 'chrome verse', 'Chrome prompt runs');

    const firefoxWin: AiWindow = {
        ai: {
            languageModel: {
                capabilities: async () => ({ available: 'available' }),
                create: async (opts) => {
                    assert(opts?.systemPrompt === 'be mean', 'Firefox receives system prompt');
                    return {
                        prompt: () =>
                            new ReadableStream({
                                start(controller) {
                                    controller.enqueue(new TextEncoder().encode('fire '));
                                    controller.enqueue(new TextEncoder().encode('verse'));
                                    controller.close();
                                },
                            }),
                        destroy: () => {},
                    };
                },
            },
        },
    };
    assert((await browserAiStatus(globals(firefoxWin))) === 'readily', 'Firefox-style ai.languageModel detected');
    const fallbackWin: AiWindow = {
        LanguageModel: {
            availability: async () => 'no',
            create: async () => ({ prompt: async () => '', destroy: () => {} }),
        },
        ai: {
            languageModel: {
                capabilities: async () => ({ available: 'available' }),
                create: async () => ({ prompt: async () => 'fallback', destroy: () => {} }),
            },
        },
    };
    assert((await browserAiStatus(globals(fallbackWin))) === 'readily', 'fallback found after unavailable primary');
    assert(
        (await runBrowserPrompt('hi', 'be mean', globals(firefoxWin))) === 'fire verse',
        'streamed response resolves',
    );

    console.log('browser-llm: all assertions passed');
})().catch((e) => {
    console.error(e);
    throw e;
});
