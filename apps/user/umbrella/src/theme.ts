export type ThemePreference = 'system' | 'light' | 'dark' | 'oled';

export interface ThemeOption {
    value: ThemePreference;
    label: string;
    glyph: string;
}

/** Theme choices shown in UI. "System" follows the OS preference. */
export const THEME_OPTIONS: readonly ThemeOption[] = [
    { value: 'system', label: 'System', glyph: '◑' },
    { value: 'light', label: 'Light', glyph: '☀' },
    { value: 'dark', label: 'Dark', glyph: '◐' },
    { value: 'oled', label: 'Lights Out', glyph: '●' },
];

/**
 * Applies a theme preference to the document root.
 * "system" removes the explicit override so the CSS media query decides.
 */
export function applyThemePreference(theme: ThemePreference | undefined): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (!theme || theme === 'system') {
        root.removeAttribute('data-theme');
        return;
    }
    root.dataset['theme'] = theme;
}

/** Reads a theme preference from localStorage, falling back to "system". */
export function readThemePreference(storageKey: string): ThemePreference {
    if (typeof localStorage === 'undefined') return 'system';
    try {
        const saved = localStorage.getItem(storageKey);
        if (saved === 'light' || saved === 'dark' || saved === 'oled' || saved === 'system') return saved;
    } catch {
        // ignore
    }
    return 'system';
}

/** Persists a theme preference to localStorage. */
export function storeThemePreference(storageKey: string, theme: ThemePreference): void {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(storageKey, theme);
    } catch {
        // ignore
    }
}
