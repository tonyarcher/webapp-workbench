import type { Theme } from '../../../packages/core/theme';
import { ACCENTS, applyAccent, getAccent, type Accent } from '../../../packages/core/accent';
import { el, setFocusKey } from '../dom';
import type { PanelHost } from '../sections';
import { SettingsSectionBase } from '../dom';

const THEMES: Array<{ value: Theme; label: string }> = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark grey' },
    { value: 'oled', label: 'Lights out' },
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

function accentOption(host: PanelHost, value: Accent, label: string, color: string): HTMLButtonElement {
    const option = el('button', getAccent() === value ? 'accent-opt active' : 'accent-opt');
    option.type = 'button';
    option.dataset['accent'] = value;
    setFocusKey(option, 'button:' + label);
    const dot = el('span', 'accent-swatch');
    dot.style.background = color;
    option.append(dot, document.createTextNode(label));
    option.addEventListener('click', () => {
        applyAccent(value, host.theme);
        document.querySelectorAll('.accent-opt').forEach((btn) => {
            btn.classList.toggle('active', (btn as HTMLElement).dataset['accent'] === value);
        });
    });
    return option;
}

/** Appearance section: theme + editorial accent swatches. */
export class AppearanceSection extends SettingsSectionBase<PanelHost> {
    protected readonly title = 'Appearance';

    protected buildBody(host: PanelHost): Node[] {
        const themeRow = el('div', 'theme-row');
        for (const theme of THEMES) themeRow.append(themeOption(host, theme.value, theme.label));

        const accentRow = el('div', 'accent-row');
        for (const entry of ACCENTS) {
            accentRow.append(accentOption(host, entry.value, entry.palette.label, entry.palette.swatch));
        }

        return [themeRow, accentRow];
    }
}
