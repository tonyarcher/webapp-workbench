import { applyThemePreference, type ThemePreference } from 'gateway-umbrella';
import { applyAccent, getAccent } from './accent';
import type { Theme } from './accent';

export type { Theme };

export function getTheme(): Theme {
    return resolveTheme(readDocumentTheme());
}

/** Reads the active theme from the document root, set by the DB-backed settings. */
export function readDocumentTheme(): ThemePreference {
    if (typeof document === 'undefined') return 'system';
    const value = document.documentElement.dataset['theme'];
    return value === 'light' || value === 'dark' || value === 'oled' ? value : 'system';
}

/** Applies a theme to the DOM; settings in IndexedDB remain the source of truth. */
export function applyTheme(theme: ThemePreference | undefined): void {
    applyThemePreference(theme);
    applyAccent(getAccent(), resolveTheme(theme));
}

export function resolveTheme(theme: ThemePreference | undefined): Theme {
    if (theme === 'light' || theme === 'dark' || theme === 'oled') return theme;
    // 'system'/absent resolves to dark, matching global.css where the unmarked
    // root uses the dark tokens (there is no prefers-color-scheme override).
    return 'dark';
}
