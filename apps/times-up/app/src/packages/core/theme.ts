import { applyThemePreference, readThemePreference, storeThemePreference } from 'gateway-umbrella';

export type Theme = 'light' | 'dark' | 'oled';

const STORAGE_KEY = 'times-up:theme';

export function getTheme(): Theme {
    const saved = readThemePreference(STORAGE_KEY);
    if (saved === 'dark' || saved === 'oled' || saved === 'light') return saved;
    return 'light';
}

export function applyTheme(theme: Theme): void {
    applyThemePreference(theme);
    storeThemePreference(STORAGE_KEY, theme);
}

export function initTheme(): void {
    applyTheme(getTheme());
}
