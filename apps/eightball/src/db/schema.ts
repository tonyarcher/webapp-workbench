import type { DBSchema, IDBPTransaction, StoreNames } from 'idb';
import { openDB } from 'idb';
import type {
    CommunitiesCacheEntry,
    MastodonAppRegistration,
    PopularServer,
    PostsCacheEntry,
    ServerRecord,
} from '../types';

export interface EightballDB extends DBSchema {
    settings: {
        key: string;
        value: { key: string; value: unknown };
    };
    auth: {
        key: string;
        value: { key: string; jwt: string; username: string };
    };
    oauthApps: {
        key: string;
        value: { key: string } & MastodonAppRegistration;
    };
    servers: {
        key: string;
        value: ServerRecord;
    };
    registry: {
        key: string;
        value: { key: string; servers: PopularServer[]; fetchedAt: number };
    };
    postsCache: {
        key: string;
        value: PostsCacheEntry;
    };
    communitiesCache: {
        key: string;
        value: CommunitiesCacheEntry;
    };
}

let dbPromise: Promise<import('idb').IDBPDatabase<EightballDB>> | null = null;

export function getDB(): Promise<import('idb').IDBPDatabase<EightballDB>> {
    if (!dbPromise) dbPromise = openEightballDb();
    return dbPromise;
}

function openEightballDb(): Promise<import('idb').IDBPDatabase<EightballDB>> {
    const DB_VERSION = 5;
    // The database name keeps its pre-rename value on purpose: renaming
    // the database would strand existing installs without their settings
    // and sessions. Product name changed; storage identity did not.
    return openDB<EightballDB>('lemmy-vertical-scroll', DB_VERSION, {
        upgrade(db, oldVersion, _newVersion, tx) {
            upgradeEightball(db, oldVersion, tx);
        },
    }).catch((error) => {
        // a failed open must not poison the session — allow a retry
        dbPromise = null;
        throw error;
    });
}

function upgradeEightball(
    db: import('idb').IDBPDatabase<EightballDB>,
    oldVersion: number,
    tx: IDBPTransaction<EightballDB, StoreNames<EightballDB>[], 'versionchange'>,
): void {
    // guards make the upgrade idempotent for v1 → v5 migrations
    ensureCore(db);
    ensureAccounts(db);
    const FIRST_SCHEMA_VERSION = 1;
    const POSTS_CACHE_CANONICAL_VERSION = 5;
    // S1b: posts cache entries switch from LemmyPost to CanonicalItem.
    // Caches are TTL'd and rebuildable, so v<5 entries are dropped and
    // refetched rather than converted through the adapter on read.
    if (
        oldVersion >= FIRST_SCHEMA_VERSION &&
        oldVersion < POSTS_CACHE_CANONICAL_VERSION &&
        db.objectStoreNames.contains('postsCache')
    ) {
        tx.objectStore('postsCache').clear();
    }
}

function ensureCore(db: import('idb').IDBPDatabase<EightballDB>): void {
    if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains('postsCache')) {
        db.createObjectStore('postsCache', { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains('communitiesCache')) {
        db.createObjectStore('communitiesCache', { keyPath: 'key' });
    }
}

function ensureAccounts(db: import('idb').IDBPDatabase<EightballDB>): void {
    if (!db.objectStoreNames.contains('auth')) {
        db.createObjectStore('auth', { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains('servers')) {
        db.createObjectStore('servers', { keyPath: 'host' });
    }
    if (!db.objectStoreNames.contains('registry')) {
        db.createObjectStore('registry', { keyPath: 'key' });
    }
    if (!db.objectStoreNames.contains('oauthApps')) {
        db.createObjectStore('oauthApps', { keyPath: 'key' });
    }
}
