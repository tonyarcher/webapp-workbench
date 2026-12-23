import { expect } from '@esm-bundle/chai';
import { availableCritiqueSources, registerCritiqueSource } from '../../src/packages/ai/critique-sources';

describe('critique sources', () => {
    it('offers model knowledge and hides web search until a provider exists', async () => {
        const sources = await availableCritiqueSources();
        expect(sources.map((source) => source.id)).to.deep.equal(['model']);
    });

    it('uses a registered web search provider', async () => {
        registerCritiqueSource({ id: 'web-search', label: 'Test search', available: async () => true });
        try {
            const sources = await availableCritiqueSources();
            expect(sources.map((source) => source.id)).to.deep.equal(['model', 'web-search']);
        } finally {
            // Leave the registry as the app starts it: web search unavailable.
            registerCritiqueSource({ id: 'web-search', label: 'Web search', available: async () => false });
        }
    });
});
