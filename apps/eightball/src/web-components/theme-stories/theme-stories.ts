import { ACCENTS, accentCssVars, applyAccent, getAccent } from '../../services/theme/accent';
import { applyTheme, getTheme, type Theme } from '../../services/theme/theme';
import { setTheme } from '../../mutations';
import styles from './theme-stories.css?inline';

const THEMES: readonly Theme[] = ['light', 'dark', 'oled'];
const THEME_LABELS: Record<Theme, string> = { light: 'Light', dark: 'Dark grey', oled: 'Lights out' };

/** Base surface values for story specimens, mirroring styles/global.css. */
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

function make<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text?: string,
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function surfaceVars(theme: Theme): Record<string, string> {
    if (theme === 'oled') {
        return {
            '--surface-lowest': 'color-mix(in srgb, var(--accent) 2%, var(--bg))',
            '--surface-low': 'color-mix(in srgb, var(--accent) 4%, var(--bg))',
            '--surface-container': 'color-mix(in srgb, var(--accent) 7%, var(--panel-bg))',
            '--surface-high': 'color-mix(in srgb, var(--accent) 10%, var(--bg))',
            '--surface-highest': 'color-mix(in srgb, var(--accent) 14%, var(--bg))',
            '--card-shadow': '0 1px 3px rgba(0, 0, 0, 0.5)',
        };
    }
    if (theme === 'light') {
        return {
            '--surface-lowest': 'color-mix(in srgb, var(--accent) 1%, var(--bg))',
            '--surface-low': 'color-mix(in srgb, var(--accent) 3%, var(--bg))',
            '--surface-container': 'color-mix(in srgb, var(--accent) 5%, var(--panel-bg))',
            '--surface-high': 'color-mix(in srgb, var(--accent) 8%, var(--bg))',
            '--surface-highest': 'color-mix(in srgb, var(--accent) 12%, var(--bg))',
            '--card-shadow': '0 1px 2px rgba(28, 25, 23, 0.06)',
        };
    }
    return {
        '--surface-lowest': 'color-mix(in srgb, var(--accent) 3%, var(--bg))',
        '--surface-low': 'color-mix(in srgb, var(--accent) 5%, var(--bg))',
        '--surface-container': 'color-mix(in srgb, var(--accent) 8%, var(--panel-bg))',
        '--surface-high': 'color-mix(in srgb, var(--accent) 12%, var(--bg))',
        '--surface-highest': 'color-mix(in srgb, var(--accent) 16%, var(--bg))',
        '--card-shadow': '0 1px 3px rgba(0, 0, 0, 0.35)',
    };
}

function specimen(theme: Theme, accent: (typeof ACCENTS)[number]['value'], onApply: () => void): HTMLButtonElement {
    const label = ACCENTS.find((entry) => entry.value === accent)?.palette.label ?? accent;
    const story = make('button', 'story');
    story.type = 'button';
    story.setAttribute('aria-label', `Apply ${label} with ${THEME_LABELS[theme]}`);

    const vars = { ...THEME_BASE[theme], ...accentCssVars(accent, theme), ...surfaceVars(theme) };
    for (const [key, value] of Object.entries(vars)) story.style.setProperty(key, value);
    story.dataset['storyTheme'] = theme;
    story.dataset['storyAccent'] = accent;

    const name = make('div', 'story-name', `${label} · ${THEME_LABELS[theme]}`);
    const area = make('div', 'specimen');
    area.dataset['theme'] = theme;
    const card = make('div', 'specimen-card');
    const media = make('div', 'specimen-media');
    const body = make('div', 'specimen-body');
    const title = make('div', 'specimen-title', 'Editorial card title');
    const pills = make('div', 'specimen-pills');
    for (const word of ['Design', 'Reading']) pills.append(make('span', 'specimen-pill', word));
    const meta = make('div', 'specimen-meta', 'Source · 2h ago');
    const cta = make('span', 'specimen-cta', 'Open');
    body.append(title, pills, meta, cta);
    card.append(media, body);
    area.append(card);
    story.append(name, area);
    story.addEventListener('click', onApply);
    return story;
}

/** Live gallery of card-on-card tonal surface stories across theme and accent palettes. */
export class ThemeStories extends HTMLElement {
    private root: HTMLDivElement | null = null;

    connectedCallback(): void {
        if (this.root) return;
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        const root = make('div', 'stories');
        root.dataset['setting'] = 'theme-stories';
        const grid = make('div', 'grid');
        for (const theme of THEMES) {
            for (const { value: accent } of ACCENTS) {
                grid.append(
                    specimen(theme, accent, () => {
                        applyTheme(theme);
                        applyAccent(accent, theme);
                        setTheme(theme);
                        this.markActive();
                        this.dispatchEvent(new CustomEvent('eb-theme-change', { bubbles: true, composed: true }));
                    }),
                );
            }
        }
        root.append(grid);
        shadow.replaceChildren(style, root);
        this.root = root;
        this.markActive();
    }

    markActive(): void {
        const theme = getTheme();
        const accent = getAccent();
        for (const story of this.root?.querySelectorAll<HTMLElement>('.story') ?? []) {
            story.classList.toggle(
                'active',
                story.dataset['storyTheme'] === theme && story.dataset['storyAccent'] === accent,
            );
        }
    }
}

customElements.define('eb-theme-stories', ThemeStories);

declare global {
    interface HTMLElementTagNameMap {
        'eb-theme-stories': ThemeStories;
    }
}
