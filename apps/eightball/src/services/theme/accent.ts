export type Accent = 'ink' | 'moss' | 'plum' | 'clay' | 'slate';
export type Theme = 'light' | 'dark' | 'oled';

const ACCENT_KEY = 'eightball:accent';

/** Editorial M3-style tonal palettes. Dark values pair with a dark on-accent token for 4.5:1 contrast. */
export interface AccentTokens {
    accent: string;
    accentText: string;
    onAccent: string;
    activeBg: string;
    activeText: string;
    badgeBg: string;
    badgeText: string;
    pinnedBg: string;
    pinnedFg: string;
}

export interface AccentPalette {
    label: string;
    swatch: string;
    light: AccentTokens;
    dark: AccentTokens;
}

export const ACCENTS: readonly { value: Accent; palette: AccentPalette }[] = [
    {
        value: 'ink',
        palette: {
            label: 'Ink',
            swatch: '#2c5282',
            light: {
                accent: '#2c5282',
                accentText: '#1e3a5f',
                onAccent: '#ffffff',
                activeBg: '#dbe8f6',
                activeText: '#1e3a5f',
                badgeBg: '#dbe8f6',
                badgeText: '#1e3a5f',
                pinnedBg: 'rgba(44, 82, 130, 0.12)',
                pinnedFg: '#1e3a5f',
            },
            dark: {
                accent: '#8ab4f8',
                accentText: '#b3d0fc',
                onAccent: '#0b1220',
                activeBg: '#1b2a3d',
                activeText: '#b3d0fc',
                badgeBg: '#1b2a3d',
                badgeText: '#d6e6ff',
                pinnedBg: 'rgba(138, 180, 248, 0.16)',
                pinnedFg: '#b3d0fc',
            },
        },
    },
    {
        value: 'moss',
        palette: {
            label: 'Moss',
            swatch: '#2f6b4f',
            light: {
                accent: '#2f6b4f',
                accentText: '#24563e',
                onAccent: '#ffffff',
                activeBg: '#dceee3',
                activeText: '#24563e',
                badgeBg: '#dceee3',
                badgeText: '#1e4633',
                pinnedBg: 'rgba(47, 107, 79, 0.12)',
                pinnedFg: '#24563e',
            },
            dark: {
                accent: '#7fd1a8',
                accentText: '#a8e6c8',
                onAccent: '#072315',
                activeBg: '#163025',
                activeText: '#a8e6c8',
                badgeBg: '#163025',
                badgeText: '#d4f5e3',
                pinnedBg: 'rgba(127, 209, 168, 0.16)',
                pinnedFg: '#a8e6c8',
            },
        },
    },
    {
        value: 'plum',
        palette: {
            label: 'Plum',
            swatch: '#6b3f78',
            light: {
                accent: '#6b3f78',
                accentText: '#573061',
                onAccent: '#ffffff',
                activeBg: '#eee1f2',
                activeText: '#573061',
                badgeBg: '#eee1f2',
                badgeText: '#4a2753',
                pinnedBg: 'rgba(107, 63, 120, 0.12)',
                pinnedFg: '#573061',
            },
            dark: {
                accent: '#d3a8e0',
                accentText: '#e5c9ee',
                onAccent: '#23102b',
                activeBg: '#2c1d33',
                activeText: '#e5c9ee',
                badgeBg: '#2c1d33',
                badgeText: '#f3e4f8',
                pinnedBg: 'rgba(211, 168, 224, 0.16)',
                pinnedFg: '#e5c9ee',
            },
        },
    },
    {
        value: 'clay',
        palette: {
            label: 'Clay',
            swatch: '#a34a2c',
            light: {
                accent: '#a34a2c',
                accentText: '#8a3b22',
                onAccent: '#ffffff',
                activeBg: '#f7e4dc',
                activeText: '#8a3b22',
                badgeBg: '#f7e4dc',
                badgeText: '#7a321c',
                pinnedBg: 'rgba(163, 74, 44, 0.12)',
                pinnedFg: '#8a3b22',
            },
            dark: {
                accent: '#f0a688',
                accentText: '#f8c7b2',
                onAccent: '#2c1109',
                activeBg: '#382016',
                activeText: '#f8c7b2',
                badgeBg: '#382016',
                badgeText: '#ffe0d1',
                pinnedBg: 'rgba(240, 166, 136, 0.16)',
                pinnedFg: '#f8c7b2',
            },
        },
    },
    {
        value: 'slate',
        palette: {
            label: 'Slate',
            swatch: '#475569',
            light: {
                accent: '#475569',
                accentText: '#334155',
                onAccent: '#ffffff',
                activeBg: '#e4e9ef',
                activeText: '#334155',
                badgeBg: '#e4e9ef',
                badgeText: '#293545',
                pinnedBg: 'rgba(71, 85, 105, 0.12)',
                pinnedFg: '#334155',
            },
            dark: {
                accent: '#a9bacd',
                accentText: '#cbd7e4',
                onAccent: '#101820',
                activeBg: '#212b36',
                activeText: '#cbd7e4',
                badgeBg: '#212b36',
                badgeText: '#e3ebf4',
                pinnedBg: 'rgba(169, 186, 205, 0.16)',
                pinnedFg: '#cbd7e4',
            },
        },
    },
];

const VALID: readonly Accent[] = ACCENTS.map((entry) => entry.value);

export function getAccent(): Accent {
    let saved = '';
    try {
        saved = localStorage.getItem(ACCENT_KEY) ?? '';
    } catch {
        return 'ink';
    }
    return VALID.includes(saved as Accent) ? (saved as Accent) : 'ink';
}

/** CSS custom properties for one accent/theme combination, used by the live gallery and the root. */
export function accentCssVars(accent: Accent, theme: Theme): Record<string, string> {
    const palette = ACCENTS.find((entry) => entry.value === accent)?.palette ?? ACCENTS[0]?.palette;
    if (!palette) return {};
    const tokens = theme === 'light' ? palette.light : palette.dark;
    return {
        '--accent': tokens.accent,
        '--accent-text': tokens.accentText,
        '--accent-strong': tokens.accent,
        '--on-accent': tokens.onAccent,
        '--focus-ring': tokens.accent,
        '--active-bg': tokens.activeBg,
        '--active-text': tokens.activeText,
        '--badge-bg': tokens.badgeBg,
        '--badge-text': tokens.badgeText,
        '--pinned-bg': tokens.pinnedBg,
        '--pinned-fg': tokens.pinnedFg,
    };
}

export function applyAccent(accent: Accent, theme: Theme): void {
    const root = document.documentElement;
    if (accent === 'ink') delete root.dataset['accent'];
    else root.dataset['accent'] = accent;
    for (const [key, value] of Object.entries(accentCssVars(accent, theme))) {
        root.style.setProperty(key, value);
    }
    try {
        localStorage.setItem(ACCENT_KEY, accent);
    } catch {
        // private mode
    }
}
