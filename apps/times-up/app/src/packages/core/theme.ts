import { applyThemePreference, readThemePreference, storeThemePreference } from 'gateway-umbrella';
import { applyAccent, getAccent } from './accent';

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
    applyAccent(getAccent(), theme);
}

export function initTheme(): void {
    applyTheme(getTheme());
}
