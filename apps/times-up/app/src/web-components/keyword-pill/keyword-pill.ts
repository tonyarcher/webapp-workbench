import styles from './keyword-pill.css?inline';
import {
    loadKeywordPreferences,
    setKeywordPreference,
    type KeywordPreference,
    type KeywordSpin,
    type KeywordVolume,
} from '../../services/storage/keyword-preferences';

const STYLE_ATTR = 'data-keyword-pill-styles';
const VOLUME_MORE = 1;
const VOLUME_LESS = -1;
const VOLUME_MUTE = -2;
const SPIN_WEIGHT = 0.5;

/** Theme styles live in a CSS file; inject once into each shadow root that uses pills. */
export function ensureKeywordPillStyles(root: ShadowRoot | HTMLElement | null | undefined): void {
    if (!root || root.querySelector(`style[${STYLE_ATTR}]`)) return;
    const style = document.createElement('style');
    style.setAttribute(STYLE_ATTR, '');
    style.textContent = styles;
    root.appendChild(style);
}

/** Signed score for learned words so top terms surface preferred vocabulary first. */
export function keywordPreferenceScoreMap(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const pref of loadKeywordPreferences()) {
        let score = pref.volume === 'more' ? VOLUME_MORE : pref.volume === 'less' ? VOLUME_LESS : VOLUME_MUTE;
        if (pref.spin === 'positive') score += SPIN_WEIGHT;
        else if (pref.spin === 'negative') score -= SPIN_WEIGHT;
        out[pref.key] = score;
    }
    return out;
}

interface Corner {
    cls: string;
    glyph: string;
    volume: KeywordVolume;
    spin: KeywordSpin;
}

const CORNERS: readonly Corner[] = [
    { cls: 'tl', glyph: '+', volume: 'more', spin: 'positive' },
    { cls: 'tr', glyph: '−', volume: 'less', spin: 'positive' },
    { cls: 'bl', glyph: '+', volume: 'more', spin: 'negative' },
    { cls: 'br', glyph: '−', volume: 'less', spin: 'negative' },
];

function findPreference(word: string): KeywordPreference | null {
    const key = word.trim().toLowerCase();
    return loadKeywordPreferences().find((pref) => pref.key === key) ?? null;
}

/** A keyword pill with 4-corner hover/focus handles for volume and spin. */
export function renderKeywordPill(word: string): HTMLElement {
    const pill = document.createElement('span');
    pill.className = 'keyword-pill';
    const text = document.createElement('span');
    text.textContent = word;
    pill.appendChild(text);

    const sync = (): void => {
        const pref = findPreference(word);
        if (pref) {
            pill.dataset['volume'] = pref.volume;
            pill.dataset['spin'] = pref.spin;
        } else {
            delete pill.dataset['volume'];
            delete pill.dataset['spin'];
        }
        pill.title = pref ? `${word}: ${pref.volume}, ${pref.spin}` : word;
    };
    sync();

    for (const corner of CORNERS) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `keyword-corner ${corner.cls}`;
        button.textContent = corner.glyph;
        button.setAttribute('aria-label', `${corner.volume === 'more' ? 'More' : 'Less'} ${word}, ${corner.spin}`);
        button.title = button.getAttribute('aria-label') ?? word;
        button.addEventListener('click', (e) => {
            e.stopPropagation();
            setKeywordPreference(word, { volume: corner.volume, spin: corner.spin });
            sync();
            pill.dispatchEvent(
                new CustomEvent('keyword-preference-changed', {
                    detail: { key: word.trim().toLowerCase() },
                    bubbles: true,
                    composed: true,
                }),
            );
        });
        pill.appendChild(button);
    }
    return pill;
}
