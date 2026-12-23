import { aiAvailability, aiStatusMessage, runAiPrompt } from '../../packages/ai/ai';
import { isProviderEnabled } from '../../packages/ai/providers';
import type { AskRequestBody, AskResult } from '../../packages/core/types';
import { askApi } from '../api';
import { retrieveAskArticles } from './ask-candidates';
import {
    ASK_SYSTEM_PROMPT,
    type AskSource,
    buildAskPrompt,
    chooseAskProvider,
    citedSources,
    toAskSources,
} from './ask-local';

export interface AskAnswer {
    text: string;
    cited: AskSource[];
}

export type AskOutcome =
    | { kind: 'answer'; answer: AskAnswer }
    | { kind: 'results'; results: AskResult[] }
    | { kind: 'guidance'; message: string };

const NO_PROVIDER_MESSAGE =
    'No AI provider is enabled. Turn on Server AI in Settings, or use Chrome with on-device AI.';

export async function chromeAskAvailable(): Promise<boolean> {
    return isProviderEnabled('chrome') && (await aiAvailability()) === 'readily';
}

async function answerWithChrome(request: AskRequestBody): Promise<AskAnswer | null> {
    try {
        const { articles, feeds } = await retrieveAskArticles(request);
        const feedTitles = new Map(feeds.map((feed) => [feed.id, feed.title] as const));
        const sources = toAskSources(articles, feedTitles);
        if (sources.length === 0) return null;
        const text = await runAiPrompt(buildAskPrompt(request.question, sources), ASK_SYSTEM_PROMPT);
        return { text: text.trim(), cited: citedSources(text, sources) };
    } catch {
        // On-device failure falls through to the server only when it is enabled.
        return null;
    }
}

/**
 * Answers an ask request with the first provider that can: Chrome on-device
 * over the local library, then the opted-in server, then guidance.
 */
export async function runAsk(request: AskRequestBody): Promise<AskOutcome> {
    const choice = chooseAskProvider(await chromeAskAvailable(), isProviderEnabled('server'));
    if (choice === 'chrome') {
        const answer = await answerWithChrome(request);
        if (answer) return { kind: 'answer', answer };
    }
    if (choice !== 'none' && isProviderEnabled('server')) {
        return { kind: 'results', results: await askApi.ask(request) };
    }
    const guidance = aiStatusMessage(await aiAvailability());
    return { kind: 'guidance', message: guidance || NO_PROVIDER_MESSAGE };
}
