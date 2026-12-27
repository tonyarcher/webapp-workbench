import { ACCENTS, applyAccent } from '../../services/theme/accent';
import { resolveTheme } from '../../services/theme/theme';
import type { ThemeSetting } from '../../types';
import { append, element as make } from '../vanilla-element';

export interface AppearanceHost {
    currentTheme(): ThemeSetting | undefined;
    onThemeChange(value: ThemeSetting): void;
    onAccentChange(): void;
}

const THEME_OPTIONS: Array<{ value: ThemeSetting; label: string }> = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'oled', label: 'Lights Out' },
];

export function renderThemeRow(host: AppearanceHost): { row: HTMLElement; select: HTMLSelectElement } {
    const row = make('div', 'wire-slider-row');
    const label = make('label', 'wire-slider-label', 'Theme');
    const select = make('select', 'theme-select');
    for (const option of THEME_OPTIONS) {
        const el = make('option', null, option.label);
        el.value = option.value;
        select.appendChild(el);
    }
    select.value = host.currentTheme() ?? 'system';
    select.id = 'theme-select';
    label.htmlFor = select.id;
    select.addEventListener('change', () => {
        const value = select.value as ThemeSetting;
        host.onThemeChange(value);
    });
    append(row, label, select);
    return { row, select };
}

export function renderAccentRow(host: AppearanceHost): HTMLDivElement {
    const row = make('div', 'accent-row');
    for (const entry of ACCENTS) {
        const option = make('button', 'accent-opt');
        option.type = 'button';
        option.dataset['accent'] = entry.value;
        option.setAttribute('aria-label', entry.palette.label + ' accent');
        const dot = make('span', 'accent-dot');
        dot.style.background = entry.palette.swatch;
        option.append(dot, document.createTextNode(entry.palette.label));
        option.addEventListener('click', () => {
            applyAccent(entry.value, resolveTheme(host.currentTheme()));
            host.onAccentChange();
        });
        row.appendChild(option);
    }
    return row;
}
