import { html, LitElement, unsafeCSS } from 'lit';
import type { TemplateResult } from 'lit';
import { ACCENTS, accentCssVars, applyAccent, getAccent } from '../../lib/theme/accent';
import { applyTheme, getTheme, type Theme } from '../../lib/theme/theme';
import styles from './sl-theme-stories.css?inline';
import { defineElement } from '../shell/define';

const THEMES: readonly Theme[] = ['light', 'dark', 'oled'];
const THEME_LABELS: Record<Theme, string> = { light: 'Light', dark: 'Dark grey', oled: 'Lights out' };
const SURFACE_LEVELS: Record<Theme, Record<string, string>> = {
    light: {
        '--surface-lowest': 'color-mix(in srgb, var(--accent) 1%, var(--bg))',
        '--surface-low': 'color-mix(in srgb, var(--accent) 3%, var(--bg))',
        '--surface-container': 'color-mix(in srgb, var(--accent) 5%, var(--panel-bg))',
        '--surface-high': 'color-mix(in srgb, var(--accent) 8%, var(--bg))',
        '--surface-highest': 'color-mix(in srgb, var(--accent) 12%, var(--bg))',
        '--card-shadow': '0 1px 2px rgba(28, 25, 23, 0.06)',
    },
    dark: {
        '--surface-lowest': 'color-mix(in srgb, var(--accent) 3%, var(--bg))',
        '--surface-low': 'color-mix(in srgb, var(--accent) 5%, var(--bg))',
        '--surface-container': 'color-mix(in srgb, var(--accent) 8%, var(--panel-bg))',
        '--surface-high': 'color-mix(in srgb, var(--accent) 12%, var(--bg))',
        '--surface-highest': 'color-mix(in srgb, var(--accent) 16%, var(--bg))',
        '--card-shadow': '0 1px 3px rgba(0, 0, 0, 0.35)',
    },
    oled: {
        '--surface-lowest': 'color-mix(in srgb, var(--accent) 2%, var(--bg))',
        '--surface-low': 'color-mix(in srgb, var(--accent) 4%, var(--bg))',
        '--surface-container': 'color-mix(in srgb, var(--accent) 7%, var(--panel-bg))',
        '--surface-high': 'color-mix(in srgb, var(--accent) 10%, var(--bg))',
        '--surface-highest': 'color-mix(in srgb, var(--accent) 14%, var(--bg))',
        '--card-shadow': '0 1px 3px rgba(0, 0, 0, 0.5)',
    },
};
const THEME_BASE: Record<Theme, Record<string, string>> = {
    light: {
        '--bg': '#faf7f2',
        '--panel-bg': '#ffffff',
        '--border': '#e3dccd',
        '--text': '#1c1917',
        '--text-muted': '#655c4f',
    },
    dark: {
        '--bg': '#16181d',
        '--panel-bg': '#1e2128',
        '--border': '#2e333d',
        '--text': '#ede8df',
        '--text-muted': '#a8a29e',
    },
    oled: {
        '--bg': '#000000',
        '--panel-bg': '#0a0908',
        '--border': '#26221c',
        '--text': '#f5f0e6',
        '--text-muted': '#a8a29e',
    },
};

function storyVars(theme: Theme, accent: (typeof ACCENTS)[number]['value']): string {
    const vars = { ...THEME_BASE[theme], ...accentCssVars(accent, theme), ...SURFACE_LEVELS[theme] };
    return Object.entries(vars)
        .map(([key, value]) => `${key}: ${value}`)
        .join('; ');
}

function renderStory(
    theme: Theme,
    accent: (typeof ACCENTS)[number]['value'],
    active: boolean,
    onPick: (theme: Theme, accent: (typeof ACCENTS)[number]['value']) => void,
): TemplateResult {
    const label = ACCENTS.find((entry) => entry.value === accent)?.palette.label ?? accent;
    const button = html`
      <button
        type="button"
        class="story ${active ? 'active' : ''}"
        style=${storyVars(theme, accent)}
        data-story-theme=${theme}
        data-story-accent=${accent}
        aria-label="Apply ${label} with ${THEME_LABELS[theme]}"
        @click=${() => onPick(theme, accent)}
      >
        <div class="story-name">${label} · ${THEME_LABELS[theme]}</div>
        <div class="specimen" data-theme=${theme}>
          <div class="specimen-card">
            <div class="specimen-media"></div>
            <div class="specimen-body">
              <div class="specimen-title">Editorial card title</div>
              <div class="specimen-pills">
                <span class="specimen-pill">Design</span>
                <span class="specimen-pill">Reading</span>
              </div>
              <div class="specimen-meta">Source · 2h ago</div>
              <span class="specimen-cta">Open</span>
            </div>
          </div>
        </div>
      </button>
    `;
    return button;
}

export class SlThemeStories extends LitElement {
    static override styles = unsafeCSS(styles);

    static override properties = {
        theme: { attribute: false },
        accent: { attribute: false },
    };

    theme: Theme = getTheme();
    accent: (typeof ACCENTS)[number]['value'] = getAccent();

    private readonly onPick = (theme: Theme, accent: (typeof ACCENTS)[number]['value']): void => {
        applyTheme(theme);
        applyAccent(accent, theme);
        this.theme = theme;
        this.accent = accent;
        this.dispatchEvent(new CustomEvent('sl-theme-change', { bubbles: true, composed: true }));
    };

    override render(): TemplateResult {
        const stories = THEMES.flatMap((theme) =>
            ACCENTS.map(({ value }) =>
                renderStory(theme, value, theme === this.theme && value === this.accent, this.onPick),
            ),
        );
        const gallery = html`
          <div class="stories" data-setting="theme-stories">
            <div class="grid">${stories}</div>
          </div>
        `;
        return gallery;
    }
}

defineElement('sl-theme-stories', SlThemeStories);

declare global {
    interface HTMLElementTagNameMap {
        'sl-theme-stories': SlThemeStories;
    }
}
