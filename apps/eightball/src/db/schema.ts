import type { DBSchema } from 'idb';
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
    const DB_VERSION = 4;
    // The database name keeps its pre-rename value on purpose: renaming
    // the database would strand existing installs without their settings
    // and sessions. Product name changed; storage identity did not.
    return openDB<EightballDB>('lemmy-vertical-scroll', DB_VERSION, {
        upgrade(db) {
            upgradeEightball(db);
        },
    }).catch((error) => {
        // a failed open must not poison the session — allow a retry
        dbPromise = null;
        throw error;
    });
}

function upgradeEightball(db: import('idb').IDBPDatabase<EightballDB>): void {
    // guards make the upgrade idempotent for v1 → v4 migrations
    ensureCore(db);
    ensureAccounts(db);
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
