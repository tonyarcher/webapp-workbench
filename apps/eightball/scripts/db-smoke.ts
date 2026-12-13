import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { getAuth, putAuth, deleteAuth } from '../src/db/auth';
import { getOAuthApp, putOAuthApp, deleteOAuthApp } from '../src/db/oauth';
import { getRegistryCache, putRegistryCache } from '../src/db/registry';
import { getDB } from '../src/db/schema';
import { deleteServer, getServer, listServers, putServer } from '../src/db/servers';
import { loadSettings, saveSettings } from '../src/db/settings';
import {
    clearCommunitiesCache,
    clearPostsCache,
    getCommunitiesCache,
    getPostsCache,
    putCommunitiesCache,
    putPostsCache,
} from '../src/db/posts-cache';
import { fromLemmyPost } from '../src/services/canonical/canonical-item';
import type { LemmyCommunity, LemmyPost } from '../src/types';

const CACHE_TTL_MS = 60_000;
const UPDATED_LAST_USED_AT = 9;

function assert(cond: unknown, msg: string): void {
    if (!cond) throw new Error(`FAIL: ${msg}`);
}

const wirePost: LemmyPost = {
    id: 1,
    name: 'p',
    url: null,
    body: null,
    thumbnailUrl: null,
    nsfw: false,
    pinnedLocal: false,
    pinnedCommunity: false,
    published: '2026-01-01T00:00:00Z',
    communityId: 1,
    communityName: 'main',
    communityActorId: 'https://lemmy.ml/c/main',
    communityTitle: 'Main',
    communityIcon: null,
    creatorActorId: 'https://lemmy.ml/u/bob',
    creatorName: 'bob',
    creatorDisplayName: null,
    creatorAvatar: null,
    score: 1,
    upvotes: 1,
    downvotes: 0,
    comments: 0,
    myVote: null,
    postUrl: 'https://lemmy.ml/post/1',
    postType: null,
    imageUrls: [],
    videoUrl: null,
    linkUrl: null,
};
const post = fromLemmyPost(wirePost, 'lemmy', 'lemmy.ml');

const community: LemmyCommunity = {
    id: 1,
    name: 'main',
    title: 'Main',
    actorId: 'https://lemmy.ml/c/main',
    local: true,
    icon: null,
    banner: null,
    description: null,
    published: '2026-01-01T00:00:00Z',
    subscribers: 10,
    posts: 5,
    comments: 2,
    subscribed: false,
    blocked: false,
};

void (async () => {
    // ---- v1 → v2 migration: simulate an existing v1 database with data ----

    const v1 = await openDB('lemmy-vertical-scroll', 1, {
        upgrade(db) {
            db.createObjectStore('settings', { keyPath: 'key' });
            db.createObjectStore('postsCache', { keyPath: 'key' });
            db.createObjectStore('communitiesCache', { keyPath: 'key' });
        },
    });
    await v1.put('settings', { key: 'settings', value: { instance: 'migrated.instance' } });
    // Pre-S1b cache entry in the old LemmyPost shape: v5 drops it (TTL'd and
    // rebuildable) instead of converting through the adapter on read.
    await v1.put('postsCache', { key: 'posts:legacy', posts: [{ id: 1 }], fetchedAt: 1 });
    v1.close();

    // the first v3 open must run the upgrade without losing v1 data
    const migrated = await loadSettings();
    assert(migrated.instance === 'migrated.instance', 'v1 settings survive the v3 migration');
    const db = await getDB();
    assert(db.objectStoreNames.contains('auth'), 'v3 schema adds the auth store');
    assert(db.objectStoreNames.contains('servers'), 'v3 schema adds the servers store');
    assert(db.objectStoreNames.contains('registry'), 'v3 schema adds the registry store');
    assert(db.objectStoreNames.contains('oauthApps'), 'v4 schema adds the oauthApps store');
    assert((await getPostsCache('posts:legacy', CACHE_TTL_MS)) === null, 'v5 migration drops legacy posts cache');

    // ---- settings ----

    const defaults = await loadSettings();
    assert(defaults.instance === 'migrated.instance', 'migrated settings load');
    await saveSettings({ instance: 'test.instance' });
    const merged = await loadSettings();
    assert(merged.instance === 'test.instance', 'instance saved');
    assert(merged.postSort === 'Hot', 'unset fields keep defaults');

    await saveSettings({ postSort: 'TopAll' });
    const again = await loadSettings();
    assert(again.instance === 'test.instance' && again.postSort === 'TopAll', 'patches accumulate');

    // concurrent saves must not drop each other's patch
    await Promise.all([saveSettings({ feedType: 'Local' }), saveSettings({ nsfwFilter: 'Exclude' })]);
    const concurrent = await loadSettings();
    assert(concurrent.feedType === 'Local' && concurrent.nsfwFilter === 'Exclude', 'concurrent saves both persist');

    // ---- posts cache ----

    await putPostsCache('posts:test.instance:All:Hot:1', [post]);
    const cached = await getPostsCache('posts:test.instance:All:Hot:1', CACHE_TTL_MS);
    assert(cached?.length === 1 && cached?.[0]!.canonicalId === 'https://lemmy.ml/post/1', 'posts cache roundtrip');

    const expired = await getPostsCache('posts:test.instance:All:Hot:1', 0);
    assert(expired === null, 'posts cache respects ttl');

    await putPostsCache('posts:test.instance:All:Hot:1', [post]);
    await clearPostsCache();
    assert((await getPostsCache('posts:test.instance:All:Hot:1', CACHE_TTL_MS)) === null, 'posts cache clears');

    // ---- communities cache ----

    await putCommunitiesCache('communities:test.instance:Hot:1', [community]);
    const cachedCommunities = await getCommunitiesCache('communities:test.instance:Hot:1', CACHE_TTL_MS);
    assert(cachedCommunities?.length === 1 && cachedCommunities?.[0]!.name === 'main', 'communities cache roundtrip');

    assert(
        (await getCommunitiesCache('communities:test.instance:Hot:1', 0)) === null,
        'communities cache respects ttl',
    );

    await clearCommunitiesCache();
    assert(
        (await getCommunitiesCache('communities:test.instance:Hot:1', CACHE_TTL_MS)) === null,
        'communities cache clears',
    );

    // ---- auth ----

    assert((await getAuth('test.instance')) === null, 'auth starts empty');
    await putAuth('test.instance', { jwt: 'jwtA', username: 'bob' });
    const session = await getAuth('test.instance');
    assert(session?.jwt === 'jwtA' && session.username === 'bob', 'auth roundtrip');
    await putAuth('test.instance', { jwt: 'jwtB', username: 'bob' });
    assert((await getAuth('test.instance'))?.jwt === 'jwtB', 'auth overwrites per instance');
    await deleteAuth('test.instance');
    assert((await getAuth('test.instance')) === null, 'auth deletes');
    await putAuth('other.instance', { jwt: 'jwtC', username: 'alice' });
    assert((await getAuth('other.instance'))?.username === 'alice', 'auth is per instance');
    await deleteAuth('other.instance');

    // ---- Mastodon OAuth app registrations (B3) ----

    assert((await getOAuthApp('mast.example')) === null, 'oauth app starts empty');
    await putOAuthApp({
        instance: 'mast.example',
        clientId: 'client-1',
        clientSecret: 'secret-1',
        redirectUri: 'https://app.example/eightball/oauth-callback.html',
        registeredAt: 7,
    });
    const registration = await getOAuthApp('mast.example');
    assert(registration?.clientId === 'client-1' && registration.clientSecret === 'secret-1', 'oauth app roundtrip');
    assert(registration?.instance === 'mast.example', 'oauth app keyed by instance');
    await putOAuthApp({
        instance: 'mast.example',
        clientId: 'client-2',
        clientSecret: 'secret-2',
        redirectUri: 'https://app.example/eightball/oauth-callback.html',
        registeredAt: 8,
    });
    assert((await getOAuthApp('mast.example'))?.clientId === 'client-2', 'oauth app overwrites per instance');
    assert((await getOAuthApp('other.example')) === null, 'oauth app is per instance');
    await deleteOAuthApp('mast.example');
    assert((await getOAuthApp('mast.example')) === null, 'oauth app deletes');

    // ---- servers ----

    assert((await listServers()).length === 0, 'servers start empty');
    await putServer({ host: 'lemmy.world', name: 'Lemmy.World', software: 'lemmy', addedAt: 1, lastUsedAt: 2 });
    await putServer({ host: 'piefed.social', name: 'PieFed', software: 'piefed', addedAt: 3, lastUsedAt: 4 });
    assert((await listServers()).length === 2, 'servers list all');
    assert((await getServer('lemmy.world'))?.name === 'Lemmy.World', 'servers get by host');
    await putServer({
        host: 'lemmy.world',
        name: 'Lemmy.World',
        software: 'lemmy',
        addedAt: 1,
        lastUsedAt: UPDATED_LAST_USED_AT,
    });
    assert((await getServer('lemmy.world'))?.lastUsedAt === UPDATED_LAST_USED_AT, 'servers upsert overwrites');
    await deleteServer('lemmy.world');
    assert((await getServer('lemmy.world')) === undefined, 'servers delete');
    await deleteServer('piefed.social');

    // ---- registry cache ----

    assert((await getRegistryCache(CACHE_TTL_MS)) === null, 'registry cache starts empty');
    await putRegistryCache([{ host: 'a.example', name: 'A', nsfw: false }]);
    const registryCached = await getRegistryCache(CACHE_TTL_MS);
    assert(registryCached?.length === 1 && registryCached?.[0]!.host === 'a.example', 'registry cache roundtrip');
    assert((await getRegistryCache(0)) === null, 'registry cache respects ttl');

    console.log('db-smoke.ts: all assertions passed');
})().catch((e) => {
    console.error(e);
    throw e;
});
