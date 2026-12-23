import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { aiApi } from '../../src/services/api';
import { resetAiAvailability, resetServerAi } from '../../src/packages/ai/ai';
import {
    AI_PROVIDER_ORDER,
    completeWithAi,
    loadProviderFlags,
    setProviderEnabled,
} from '../../src/packages/ai/providers';

interface FakeSession {
    prompt(text: string): Promise<string>;
    destroy(): void;
}

interface FakeLanguageModel {
    availability(): Promise<string>;
    create(): Promise<FakeSession>;
}

const globals = globalThis as unknown as { LanguageModel?: FakeLanguageModel };
const CHROME_SUMMARY = 'chrome summary';
const SERVER_SUMMARY = 'server summary';

let originalLanguageModel: FakeLanguageModel | undefined;
let availability = 'readily';
let promptImpl: (text: string) => Promise<string> = async () => CHROME_SUMMARY;
let serverAvailable = false;
const serverCalls: Array<{ title: string | undefined; text: string; length: string | undefined }> = [];
const originalStatus = aiApi.status;
const originalSummarize = aiApi.summarize;
const originalFlags = loadProviderFlags();

describe('AI provider order', () => {
    beforeEach(() => {
        originalLanguageModel = globals.LanguageModel;
        availability = 'readily';
        promptImpl = async () => CHROME_SUMMARY;
        serverAvailable = false;
        serverCalls.length = 0;
        globals.LanguageModel = {
            availability: async () => availability,
            create: async () => ({
                prompt: (text: string) => promptImpl(text),
                destroy: () => undefined,
            }),
        };
        aiApi.status = async () => ({ available: serverAvailable, provider: 'test', model: 'test' });
        aiApi.summarize = async (title, text, length) => {
            serverCalls.push({ title, text, length });
            return { summary: SERVER_SUMMARY };
        };
        resetAiAvailability();
        resetServerAi();
        setProviderEnabled('chrome', true);
        setProviderEnabled('server', false);
    });

    afterEach(() => {
        if (originalLanguageModel === undefined) delete globals.LanguageModel;
        else globals.LanguageModel = originalLanguageModel;
        aiApi.status = originalStatus;
        aiApi.summarize = originalSummarize;
        for (const id of AI_PROVIDER_ORDER) setProviderEnabled(id, originalFlags[id]);
        resetAiAvailability();
        resetServerAi();
    });

    it('keeps Chrome first and the server last', () => {
        expect(AI_PROVIDER_ORDER).to.deep.equal(['chrome', 'server']);
    });

    it('uses Chrome when it is available, even with the server enabled', async () => {
        setProviderEnabled('server', true);
        serverAvailable = true;
        expect(await completeWithAi({ kind: 'prompt', prompt: 'Summarize this.' })).to.equal(CHROME_SUMMARY);
        expect(serverCalls).to.deep.equal([]);
    });

    it('skips the server when it is disabled, even if it is available', async () => {
        serverAvailable = true;
        availability = 'no';
        let failure: unknown;
        try {
            await completeWithAi({ kind: 'prompt', prompt: 'Summarize this.' });
        } catch (error) {
            failure = error;
        }
        expect(failure).to.be.instanceOf(Error);
        expect(serverCalls).to.deep.equal([]);
    });

    it('uses the server only when it is enabled and Chrome is unavailable', async () => {
        setProviderEnabled('server', true);
        serverAvailable = true;
        availability = 'no';
        expect(await completeWithAi({ kind: 'prompt', prompt: 'Summarize this.' })).to.equal(SERVER_SUMMARY);
        expect(serverCalls).to.have.length(1);
    });

    it('falls through to an enabled server when Chrome fails', async () => {
        setProviderEnabled('server', true);
        serverAvailable = true;
        promptImpl = async () => {
            throw new Error('chrome failed');
        };
        expect(await completeWithAi({ kind: 'prompt', prompt: 'Summarize this.' })).to.equal(SERVER_SUMMARY);
        expect(serverCalls).to.have.length(1);
    });

    it('passes a summary task to the server with its title and length intact', async () => {
        setProviderEnabled('server', true);
        serverAvailable = true;
        availability = 'no';
        const summary = await completeWithAi({ kind: 'summarize', title: 'A title', body: 'A body', length: 'brief' });
        expect(summary).to.equal(SERVER_SUMMARY);
        expect(serverCalls).to.deep.equal([{ title: 'A title', text: 'A body', length: 'brief' }]);
    });
});
