import styles from './theme-stories.css?inline';
import { applyAccent, accentCssVars, ACCENTS, getAccent, type Accent } from '../../packages/core/accent';
import { applyTheme, getTheme, type Theme } from '../../packages/core/theme';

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

function specimen(theme: Theme, accent: Accent, onApply: () => void): HTMLElement {
    const story = document.createElement('button');
    story.type = 'button';
    story.className = 'story';
    const label = ACCENTS.find((entry) => entry.value === accent)!.palette.label;
    story.setAttribute('aria-label', 'Apply ' + label + ' with ' + THEME_LABELS[theme]);

    for (const [key, value] of Object.entries({ ...THEME_BASE[theme], ...accentCssVars(accent, theme) })) {
        story.style.setProperty(key, value);
    }
    story.dataset['storyTheme'] = theme;
    story.dataset['storyAccent'] = accent;

    const name = document.createElement('div');
    name.className = 'story-name';
    name.textContent = label + ' · ' + THEME_LABELS[theme];

    const area = document.createElement('div');
    area.className = 'specimen';
    area.dataset['theme'] = theme;
    const card = document.createElement('div');
    card.className = 'specimen-card';
    const media = document.createElement('div');
    media.className = 'specimen-media';
    const body = document.createElement('div');
    body.className = 'specimen-body';
    const title = document.createElement('div');
    title.className = 'specimen-title';
    title.textContent = 'Editorial card title';
    const pills = document.createElement('div');
    pills.className = 'specimen-pills';
    for (const word of ['Design', 'Reading']) {
        const pill = document.createElement('span');
        pill.className = 'specimen-pill';
        pill.textContent = word;
        pills.append(pill);
    }
    const meta = document.createElement('div');
    meta.className = 'specimen-meta';
    meta.textContent = 'Source · 2h ago';
    const cta = document.createElement('span');
    cta.className = 'specimen-cta';
    cta.textContent = 'Open';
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
        const root = document.createElement('div');
        root.className = 'stories';
        root.dataset['setting'] = 'theme-stories';
        const intro = document.createElement('p');
        intro.className = 'intro';
        intro.textContent =
            'Tonal cards on cards, tinted from the active editorial accent. Pick any story to apply it.';
        const grid = document.createElement('div');
        grid.className = 'grid';
        for (const theme of THEMES) {
            for (const { value: accent } of ACCENTS) {
                grid.append(
                    specimen(theme, accent, () => {
                        applyTheme(theme);
                        applyAccent(accent, theme);
                        this.markActive();
                    }),
                );
            }
        }
        root.append(intro, grid);
        shadow.replaceChildren(style, root);
        this.root = root;
        this.markActive();
    }

    private markActive(): void {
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

customElements.define('theme-stories', ThemeStories);

declare global {
    interface HTMLElementTagNameMap {
        'theme-stories': ThemeStories;
    }
}
