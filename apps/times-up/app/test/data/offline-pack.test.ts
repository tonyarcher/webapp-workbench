import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { setActiveAccount } from '../../src/db/db';
import {
    PACK_CACHE,
    collectPackImages,
    emptyManifest,
    loadPackManifest,
    packBodyText,
    packProgress,
    packStatusLine,
    planPack,
    savePackManifest,
    selectEvictions,
} from '../../src/services/storage/offline-pack';
import { clearOfflinePack, packRequestUrl, runOfflinePack } from '../../src/services/storage/offline-pack-run';
import type { SavedArticleSnapshot } from '../../src/packages/core/types';

const EXPECTED_IMAGE_BYTES = 6;
const TEST_CAP_BYTES = 150;
const FETCH_BODY_LENGTH = 100;
const EXPECTED_TOTAL_COUNT = 3;
const EXPECTED_DONE_COUNT = 3;
const EXPECTED_ITEM_BYTES = 12;
const TOTAL_PACK_ITEMS = 3;
const PACKED_ITEM_COUNT = 5;
const EXPECTED_PROGRESS_HALF = 0.5;
const EVICTION_LIMIT_BYTES_50 = 50;
const EVICTION_LIMIT_BYTES_200 = 200;
const EVICTION_LIMIT_BYTES_120 = 120;

function snapshot(id: string, extra: Partial<SavedArticleSnapshot> = {}): SavedArticleSnapshot {
    return { id, articleId: `a-${id}`, title: `Title ${id}`, savedAt: 1000, ...extra };
}

describe('offline pack planning', () => {
    it('packs unpacked articles and resumes past packed ones', () => {
        const manifest = emptyManifest();
        manifest.items['a'] = { bytes: 10, imageBytes: 0, images: 0, packedAt: 1 };
        const planned = planPack([snapshot('a'), snapshot('b')], manifest);
        expect(planned.map((item) => item.id)).to.deep.equal(['b']);
    });

    it('evicts oldest-packed first until under the cap', () => {
        const items = [
            { id: 'old', bytes: 60, packedAt: 1 },
            { id: 'mid', bytes: 60, packedAt: 2 },
            { id: 'new', bytes: 60, packedAt: 3 },
        ];
        expect(selectEvictions(items, EVICTION_LIMIT_BYTES_120)).to.deep.equal(['old']);
        expect(selectEvictions(items, EVICTION_LIMIT_BYTES_200)).to.deep.equal([]);
        expect(selectEvictions(items, 0)).to.deep.equal(['old', 'mid', 'new']);
    });

    it('counts measured image bytes toward the cap', () => {
        const items = [
            { id: 'pics', bytes: 10, imageBytes: 100, packedAt: 1 },
            { id: 'text', bytes: 10, imageBytes: 0, packedAt: 2 },
        ];
        expect(selectEvictions(items, EVICTION_LIMIT_BYTES_50)).to.deep.equal(['pics']);
    });

    it('reports progress clamped to a unit interval', () => {
        expect(packProgress(0, 0)).to.equal(0);
        expect(packProgress(1, 2)).to.equal(EXPECTED_PROGRESS_HALF);
        expect(packProgress(PACKED_ITEM_COUNT, 2)).to.equal(1);
    });

    it('describes empty, partial, and failed packs', () => {
        expect(packStatusLine(0, 0, 0)).to.equal('Nothing to pack.');
        expect(packStatusLine(2, TOTAL_PACK_ITEMS, 0)).to.equal('Packed 2 of 3.');
        expect(packStatusLine(2, TOTAL_PACK_ITEMS, 1)).to.equal('Packed 2 of 3. 1 failed.');
    });

    it('collects cacheable images and skips the rest', () => {
        const doc = new DOMParser().parseFromString(
            '<img src="https://a.example/1.png"><img src="https://a.example/1.png">' +
                '<img src="data:image/png;base64,AAA"><img src="/relative.png"><img>',
            'text/html',
        );
        expect(collectPackImages(doc, 1)).to.deep.equal(['https://a.example/1.png']);
    });

    it('reads the body from the snapshot before fetching', async () => {
        expect(await packBodyText(snapshot('a', { content: 'inline' }), async () => 'fetched')).to.equal('inline');
        expect(await packBodyText(snapshot('a', { content: undefined }), async () => 'fetched')).to.equal('fetched');
        expect(await packBodyText(snapshot('no-article', { articleId: undefined }), async () => 'fetched')).to.equal(
            null,
        );
    });
});

describe('offline pack storage', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
        setActiveAccount('test-user');
        localStorage.removeItem('times-up:offline-pack');
        localStorage.removeItem('times-up:test-user:offline-pack');
    });

    afterEach(async () => {
        globalThis.fetch = originalFetch;
        setActiveAccount(null);
        localStorage.removeItem('times-up:offline-pack');
        localStorage.removeItem('times-up:test-user:offline-pack');
        const cache = await caches.open(PACK_CACHE);
        for (const request of await cache.keys()) await cache.delete(request);
    });

    it('round-trips the manifest and recovers from garbage', () => {
        const manifest = emptyManifest();
        manifest.items['a'] = { bytes: 12, imageBytes: 6, images: 1, packedAt: 7 };
        savePackManifest(manifest);
        expect(loadPackManifest().items['a']?.bytes).to.equal(EXPECTED_ITEM_BYTES);
        expect(loadPackManifest().items['a']?.imageBytes).to.equal(EXPECTED_IMAGE_BYTES);
        for (let i = localStorage.length - 1; i >= 0; i -= 1) {
            const key = localStorage.key(i);
            if (key?.includes('offline-pack')) localStorage.setItem(key, '###');
        }
        expect(loadPackManifest().items).to.deep.equal({});
    });

    it('packs bodies and images with progress and resume', async () => {
        const seen: string[] = [];
        globalThis.fetch = async (input: RequestInfo | URL) => {
            seen.push(String(input));
            throw new Error('image fetches must go through the injected fetcher');
        };
        const fetchBody = async () => '<p>Body <img src="https://cdn.example/img.png"></p>';
        const fetchImage = async () => ({
            bytes: new TextEncoder().encode('pixels').buffer,
            contentType: 'image/png',
        });
        const items = [snapshot('a'), snapshot('b')];
        const progress: Array<{ done: number; total: number }> = [];
        const first = await runOfflinePack(items, {
            fetchBody,
            fetchImage,
            onProgress: (manifest) => progress.push({ done: manifest.done, total: manifest.total }),
        });
        expect(first.done).to.equal(2);
        expect(first.failed).to.deep.equal([]);
        expect(progress[progress.length - 1]).to.deep.equal({ done: 2, total: 2 });
        const cache = await caches.open(PACK_CACHE);
        const body = await cache.match(packRequestUrl('offline:body:a'));
        expect(await body?.text()).to.contain('Body');
        expect(await cache.match(packRequestUrl('offline:image:a:0'))).to.not.equal(undefined);

        const second = await runOfflinePack(items, { fetchBody, fetchImage });
        expect(second.done).to.equal(2);
        expect(seen).to.deep.equal([]);

        const grown = [...items, snapshot('c')];
        const third = await runOfflinePack(grown, { fetchBody, fetchImage });
        expect(third.done).to.equal(EXPECTED_DONE_COUNT);
        expect(third.total).to.equal(EXPECTED_TOTAL_COUNT);
    });

    it('records failures without stopping the pack', async () => {
        const fetchBody = async (id: string) => {
            if (id === 'a-good') return 'body';
            throw new Error('gone');
        };
        const result = await runOfflinePack([snapshot('good'), snapshot('bad')], { fetchBody });
        expect(result.done).to.equal(2);
        expect(result.failed).to.deep.equal(['bad']);
        expect(Object.keys(result.items)).to.deep.equal(['good']);
    });

    it('stops promptly when cancelled', async () => {
        let calls = 0;
        const fetchBody = async () => {
            calls += 1;
            return 'body';
        };
        const result = await runOfflinePack([snapshot('a'), snapshot('b')], {
            fetchBody,
            isCancelled: () => true,
        });
        expect(result.done).to.equal(0);
        expect(calls).to.equal(0);
    });

    it('evicts oldest-packed articles past the cap', async () => {
        const fetchBody = async () => 'x'.repeat(FETCH_BODY_LENGTH);
        await runOfflinePack([snapshot('old'), snapshot('new')], {
            fetchBody,
            now: (() => {
                let t = 0;
                return () => (t += 1);
            })(),
        });
        const capped = loadPackManifest();
        capped.capBytes = TEST_CAP_BYTES;
        const { savePackManifest: save } = await import('../../src/services/storage/offline-pack');
        save(capped);
        const cache = await caches.open(PACK_CACHE);
        const before = (await cache.keys()).length;
        expect(before).to.be.greaterThan(0);
        await runOfflinePack([], { fetchBody });
        const after = loadPackManifest();
        expect(Object.keys(after.items)).to.deep.equal(['new']);
        expect(await cache.match(packRequestUrl('offline:body:old'))).to.equal(undefined);
    });

    it('clears blobs and the manifest together', async () => {
        const fetchBody = async () => 'body';
        await runOfflinePack([snapshot('a')], { fetchBody });
        await clearOfflinePack();
        expect(loadPackManifest().items).to.deep.equal({});
        const cache = await caches.open(PACK_CACHE);
        expect(await cache.keys()).to.deep.equal([]);
    });

    it('clears the manifest even when the cache cannot open', async () => {
        const fetchBody = async () => 'body';
        await runOfflinePack([snapshot('a')], { fetchBody });
        expect(Object.keys(loadPackManifest().items)).to.have.lengthOf(1);
        try {
            await clearOfflinePack(async () => {
                throw new Error('no cache');
            });
        } catch {
            // The manifest is already gone; blobs may linger for a retry.
        }
        expect(loadPackManifest().items).to.deep.equal({});
    });

    it('records measured image bytes with the entry', async () => {
        const fetchBody = async () => '<img src="https://cdn.example/img.png">';
        const fetchImage = async () => ({
            bytes: new TextEncoder().encode('pixels').buffer,
            contentType: 'image/png',
        });
        const result = await runOfflinePack([snapshot('a')], { fetchBody, fetchImage });
        expect(result.items['a']?.images).to.equal(1);
        expect(result.items['a']?.imageBytes).to.equal(EXPECTED_IMAGE_BYTES);
    });
});
