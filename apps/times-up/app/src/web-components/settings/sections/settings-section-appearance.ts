import type { Theme } from '../../../packages/core/theme';
import type { Accent } from '../../../packages/core/accent';
import { applyAccent, getAccent } from '../../../packages/core/accent';
import { el, setFocusKey } from '../dom';
import type { PanelHost } from '../sections';
import { SettingsSectionBase } from '../dom';

const THEMES: Array<{ value: Theme; label: string }> = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark grey' },
    { value: 'oled', label: 'Lights out' },
];

const ACCENTS: Array<{ value: Accent; label: string; color: string }> = [
    { value: 'vermilion', label: 'Vermilion', color: '#c2410c' },
    { value: 'cobalt', label: 'Cobalt', color: '#2563eb' },
    { value: 'emerald', label: 'Emerald', color: '#16a34a' },
    { value: 'violet', label: 'Violet', color: '#7c3aed' },
    { value: 'rose', label: 'Rose', color: '#e11d48' },
];

function themeOption(host: PanelHost, value: Theme, label: string): HTMLButtonElement {
    const option = el('button', host.theme === value ? 'theme-opt active' : 'theme-opt');
    option.type = 'button';
    option.dataset['theme'] = value;
    setFocusKey(option, 'button:' + label);
    option.append(el('span', 'swatch ' + value), document.createTextNode(label));
    option.addEventListener('click', (event) => host.onThemeClick(event));
    return option;
}

function accentOption(value: Accent, label: string, color: string): HTMLButtonElement {
    const option = el('button', getAccent() === value ? 'accent-opt active' : 'accent-opt');
    option.type = 'button';
    option.dataset['accent'] = value;
    setFocusKey(option, 'button:' + label);
    const dot = el('span', 'accent-swatch');
    dot.style.background = color;
    option.append(dot, document.createTextNode(label));
    option.addEventListener('click', () => {
        applyAccent(value);
        document.querySelectorAll('.accent-opt').forEach((btn) => {
            btn.classList.toggle('active', (btn as HTMLElement).dataset['accent'] === value);
        });
    });
    return option;
}

/** Appearance section: theme + accent swatches. */
export class AppearanceSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Appearance';

    protected buildBody(host: PanelHost): Node[] {
        const themeRow = el('div', 'theme-row');
        for (const theme of THEMES) themeRow.append(themeOption(host, theme.value, theme.label));

        const accentRow = el('div', 'accent-row');
        for (const accent of ACCENTS) accentRow.append(accentOption(accent.value, accent.label, accent.color));

        return [themeRow, accentRow];
    }
}
