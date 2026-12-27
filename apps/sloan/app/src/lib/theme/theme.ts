import { applyThemePreference, type ThemePreference } from 'gateway-umbrella';
import { applyAccent, getAccent } from './accent';
import type { Theme } from './accent';

export type { Theme };

const STORAGE_KEY = 'sloan:theme';

export function getTheme(): Theme {
    return resolveTheme(readTheme());
}

export function readTheme(): ThemePreference {
    if (typeof localStorage === 'undefined') return 'system';
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === 'light' || saved === 'dark' || saved === 'oled' || saved === 'system') return saved;
    } catch {}
    return 'system';
}

export function storeTheme(theme: ThemePreference): void {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(STORAGE_KEY, theme);
    } catch {}
}

export function applyTheme(theme: ThemePreference | undefined): void {
    applyThemePreference(theme);
    storeTheme(theme ?? 'system');
    const resolved = resolveTheme(theme);
    applyAccent(getAccent(), resolved);
}

export function initTheme(): void {
    applyTheme(readTheme());
}

export function resolveTheme(theme: ThemePreference | undefined): Theme {
    if (theme === 'light' || theme === 'dark' || theme === 'oled') return theme;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
        return 'light';
    }
    return 'dark';
}
