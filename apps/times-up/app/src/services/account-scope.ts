import { currentAccountId } from './auth';

const GLOBAL_KEYS = new Set(['times-up:theme']);

export function isGlobalKey(key: string): boolean {
    return GLOBAL_KEYS.has(key) || key.startsWith('times-up.auth.');
}

export function scopedAccountKey(key: string, accountId: string | null = currentAccountId()): string {
    if (!accountId || isGlobalKey(key)) return key;
    return `times-up:${accountId}:${key.slice('times-up:'.length)}`;
}

export function getScopedItem(key: string): string | null {
    try {
        const scoped = scopedAccountKey(key);
        const value = localStorage.getItem(scoped);
        if (value !== null || scoped === key) return value;
        // Migrate legacy unscoped value once for this account, then remove the
        // legacy key so it cannot leak into or be overwritten by other accounts.
        const legacy = localStorage.getItem(key);
        if (legacy === null) return null;
        localStorage.setItem(scoped, legacy);
        localStorage.removeItem(key);
        return legacy;
    } catch {
        return null;
    }
}

export function setScopedItem(key: string, value: string): void {
    try {
        const scoped = scopedAccountKey(key);
        localStorage.setItem(scoped, value);
        // A save before any read must not strand the legacy unscoped value
        // for the next account to migrate and claim (#217).
        if (scoped !== key) localStorage.removeItem(key);
    } catch {
        // storage unavailable
    }
}

export function removeScopedItem(key: string): void {
    try {
        localStorage.removeItem(scopedAccountKey(key));
    } catch {
        // storage unavailable
    }
}

export function removeAccountScopedStorage(accountId: string): void {
    try {
        const prefix = `times-up:${accountId}:`;
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key?.startsWith(prefix)) keys.push(key);
        }
        for (const key of keys) localStorage.removeItem(key);
    } catch {
        // storage unavailable
    }
}
