import type { Theme } from '../../../packages/core/theme';
import { el, setFocusKey } from '../settings-general-dom';
import type { SettingsGeneralSectionsHost } from '../settings-general-sections';
import { SettingsSectionBase } from '../settings-general-dom';

const THEMES: Array<{ value: Theme; label: string }> = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark grey' },
    { value: 'oled', label: 'Lights out' },
];

function themeOption(host: SettingsGeneralSectionsHost, value: Theme, label: string): HTMLButtonElement {
    const option = el('button', host.theme === value ? 'theme-opt active' : 'theme-opt');
    option.type = 'button';
    option.dataset['theme'] = value;
    setFocusKey(option, 'button:' + label);
    option.append(el('span', 'swatch ' + value), document.createTextNode(label));
    option.addEventListener('click', (event) => host.onThemeClick(event));
    return option;
}

/** Appearance section: theme swatches. */
export class AppearanceSection extends SettingsSectionBase<SettingsGeneralSectionsHost> {
    protected readonly title = 'Appearance';

    protected buildBody(host: SettingsGeneralSectionsHost): Node[] {
        const row = el('div', 'theme-row');
        for (const theme of THEMES) row.append(themeOption(host, theme.value, theme.label));
        return [row];
    }
}
