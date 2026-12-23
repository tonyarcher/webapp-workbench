// Server AI smoke: direct server summarize works, while summarizeBest prefers
// Chrome and leaves the parked server alone unless the user enables it.
import { assert } from '../smoke-assert';

const TOKEN_TTL_SECONDS = 900;
const MILLISECONDS_PER_SECOND = 1000;

// ---- server AI summarize: use when available, local fallback ----
{
    const { resetAiAvailability, resetServerAi, summarizeBest, summarizeWithServer } =
        await import('../../src/packages/ai/ai');
    const shims = globalThis as Record<string, unknown>;
    const realFetch = shims['fetch'];
    const realWindow = shims['window'];
    const realLM = (shims as Record<string, unknown>)['LanguageModel'];
    shims['window'] = { dispatchEvent: () => false };
    const store = shims['localStorage'] as { setItem: (k: string, v: string) => void } | undefined;
    store?.setItem(
        'times-up.auth.tokens',
        JSON.stringify({
            access: 'test-access',
            refresh: 'r',
            exp: Math.floor(Date.now() / MILLISECONDS_PER_SECOND) + TOKEN_TTL_SECONDS,
        }),
    );
    const seen: Array<{ url: string; auth: string | null; body: string | null }> = [];
    let summarizeMode: 'ok' | 'fail' = 'ok';
    let serverAvailable = true;
    shims['fetch'] = async (url: unknown, init?: { headers?: Record<string, string>; body?: unknown }) => {
        const path = String(url);
        seen.push({
            url: path,
            auth: init?.headers?.['Authorization'] ?? null,
            body: typeof init?.body === 'string' ? init.body : null,
        });
        if (path.endsWith('/api/ai/status')) {
            return new Response(JSON.stringify({ available: serverAvailable, provider: 'ollama', model: 'qwen3:8b' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }
        if (path.endsWith('/api/ai/summarize')) {
            if (summarizeMode === 'fail') {
                return new Response(JSON.stringify({ error: 'internal error' }), {
                    status: 500,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            return new Response(JSON.stringify({ summary: '- server' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }
        throw new Error('unexpected ' + path);
    };
    let chromeAvailability = 'available';
    (shims as Record<string, unknown>)['LanguageModel'] = {
        availability: async () => chromeAvailability,
        create: async () => ({ prompt: async () => 'LOCAL', destroy: () => {} }),
    };
    try {
        resetServerAi();
        assert((await summarizeWithServer('T', 'body')) === '- server', 'server summarize returns model text');
        assert(
            seen.some((s) => s.url.endsWith('/api/ai/summarize') && (s.body?.includes('"title":"T"') ?? false)),
            'server summarize posts title and text',
        );
        assert(
            seen.some((s) => s.url.endsWith('/api/ai/summarize') && (s.body?.includes('"length":"standard"') ?? false)),
            'server summarize posts the default length',
        );
        assert(
            seen.every((s) => s.auth === 'Bearer test-access'),
            'server AI sends the Bearer token',
        );

        resetAiAvailability();
        resetServerAi();
        const beforeChromeFirst = seen.length;
        assert((await summarizeBest('T', 'body')) === 'LOCAL', 'best uses Chrome when it is available');
        assert(
            !seen.slice(beforeChromeFirst).some((s) => s.url.endsWith('/api/ai/summarize')),
            'Chrome first does not call the server',
        );

        // The server provider is parked and disabled by default, so with no
        // Chrome there is nothing to answer.
        chromeAvailability = 'no';
        resetAiAvailability();
        resetServerAi();
        let noProvider = false;
        try {
            await summarizeBest('T', 'body');
        } catch {
            noProvider = true;
        }
        assert(noProvider, 'the parked server is not used by default');
    } finally {
        (shims as Record<string, unknown>)['LanguageModel'] = realLM;
        shims['fetch'] = realFetch;
        shims['window'] = realWindow;
    }
}
