// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCENTS, accentCssVars, applyAccent, getAccent } from './accent';
import { applyTheme, getTheme, initTheme, readTheme, resolveTheme } from './theme';

beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-accent');
    for (const key of [
        '--accent',
        '--accent-text',
        '--on-accent',
        '--focus-ring',
        '--active-bg',
        '--active-text',
        '--badge-bg',
        '--badge-text',
        '--pinned-bg',
        '--pinned-fg',
        '--accent-strong',
    ]) {
        document.documentElement.style.removeProperty(key);
    }
});

describe('editorial theme core', () => {
    it('exposes all five editorial accents with light and dark tokens', () => {
        expect(ACCENTS.map((entry) => entry.value)).toEqual(['ink', 'moss', 'plum', 'clay', 'slate']);
        for (const { value, palette } of ACCENTS) {
            expect(palette.light.accent).toBeTruthy();
            expect(palette.dark.onAccent).toBeTruthy();
            expect(accentCssVars(value, 'light')['--accent']).toBe(palette.light.accent);
            expect(accentCssVars(value, 'dark')['--accent']).toBe(palette.dark.accent);
        }
    });

    it('defaults to ink on invalid or missing accent storage', () => {
        localStorage.setItem('sloan:accent', 'gold');
        expect(getAccent()).toBe('ink');
        localStorage.removeItem('sloan:accent');
        expect(getAccent()).toBe('ink');
    });

    it('applies accent tokens and removes the data-accent attribute for ink', () => {
        applyAccent('plum', 'dark');
        expect(document.documentElement.dataset['accent']).toBe('plum');
        expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#d3a8e0');
        expect(getAccent()).toBe('plum');
        applyAccent('ink', 'light');
        expect(document.documentElement.hasAttribute('data-accent')).toBe(false);
        expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#2c5282');
    });

    it('stores and applies theme preferences', () => {
        expect(readTheme()).toBe('system');
        applyTheme('oled');
        expect(document.documentElement.getAttribute('data-theme')).toBe('oled');
        expect(localStorage.getItem('sloan:theme')).toBe('oled');
        expect(getTheme()).toBe('oled');
        applyTheme('light');
        expect(getTheme()).toBe('light');
        applyTheme(undefined);
        expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('dark') }));
        expect(getTheme()).toBe('dark');
        vi.unstubAllGlobals();
    });

    it('initializes from stored theme and resolves system preference', () => {
        localStorage.setItem('sloan:theme', 'dark');
        initTheme();
        expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('dark') }));
        expect(resolveTheme('system')).toBe('dark');
        expect(resolveTheme('oled')).toBe('oled');
        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('light') }));
        expect(resolveTheme('system')).toBe('light');
        vi.unstubAllGlobals();
    });
});
