const SAMPLE_MAX_CHARS = 500;
const LATIN_MAJORITY_RATIO = 0.5;
export function detectLanguage(text: string): string {
    const sample = text.replace(/<[^>]*>/g, ' ').slice(0, SAMPLE_MAX_CHARS);
    if (!/[\p{L}]/u.test(sample)) return 'en';
    const latin = (sample.match(/[a-zA-Z]/g) || []).length;
    const total = sample.replace(/\s/g, '').length || 1;
    const ratio = latin / total;
    if (ratio < LATIN_MAJORITY_RATIO) {
        // Non-Latin script; crude bucketing
        if (/[а-яА-Я]/.test(sample)) return 'ru';
        if (/[一-龯]/.test(sample)) return 'zh';
        if (/[ぁ-んァ-ン]/.test(sample)) return 'ja';
        if (/[가-힣]/.test(sample)) return 'ko';
        if (/[α-ωΑ-Ω]/.test(sample)) return 'el';
        if (/[א-ת]/.test(sample)) return 'he';
        if (/[ء-ي]/.test(sample)) return 'ar';
        return 'non-Latin';
    }
    return latinLanguage(sample);
}

const MIN_STOPWORD_HITS = 3;

const STOPWORDS: Record<string, readonly string[]> = {
    en: [
        'the',
        'of',
        'and',
        'to',
        'in',
        'is',
        'for',
        'on',
        'with',
        'that',
        'this',
        'was',
        'are',
        'be',
        'has',
        'a',
        'i',
        'do',
        'as',
    ],
    es: ['el', 'la', 'de', 'que', 'en', 'los', 'del', 'se', 'las', 'por', 'un', 'una', 'para', 'con', 'no', 'es'],
    de: ['der', 'die', 'und', 'in', 'den', 'ist', 'ein', 'eine', 'mit', 'das', 'auf', 'für', 'sich', 'nicht', 'es'],
    fr: ['le', 'la', 'les', 'des', 'de', 'est', 'un', 'une', 'et', 'à', 'au', 'aux', 'du', 'ce', 'qui', 'dans'],
    pt: ['o', 'a', 'os', 'as', 'de', 'do', 'da', 'em', 'um', 'uma', 'para', 'com', 'que', 'não', 'se', 'dos'],
    it: ['il', 'lo', 'la', 'i', 'di', 'che', 'e', 'un', 'una', 'per', 'con', 'non', 'del', 'delle', 'questo'],
    nl: ['de', 'het', 'een', 'van', 'ik', 'te', 'dat', 'op', 'met', 'voor', 'zijn', 'niet', 'aan', 'ook', 'als'],
    pl: ['i', 'w', 'nie', 'to', 'się', 'na', 'z', 'do', 'że', 'jest', 'aby', 'po', 'od', 'za', 'jak'],
};

/**
 * Latin-script detection by stopword scoring: a non-English language must
 * clear a minimum hit count and strictly beat the English score, so short
 * or ambiguous samples stay English instead of wearing a wrong badge.
 */
function latinLanguage(sample: string): string {
    const tokens = sample.toLowerCase().match(/[\p{L}]+/gu) ?? [];
    const scores = new Map<string, number>();
    for (const token of tokens) {
        for (const [lang, words] of Object.entries(STOPWORDS)) {
            if (words.includes(token)) scores.set(lang, (scores.get(lang) ?? 0) + 1);
        }
    }
    const english = scores.get('en') ?? 0;
    let bestLang = 'en';
    let bestScore = english;
    for (const [lang, score] of scores) {
        if (lang !== 'en' && score >= MIN_STOPWORD_HITS && score > bestScore) {
            bestLang = lang;
            bestScore = score;
        }
    }
    return bestLang;
}

export const LANGUAGE_NAMES: Record<string, string> = {
    en: 'English',
    ru: 'Russian',
    zh: 'Chinese',
    ja: 'Japanese',
    ko: 'Korean',
    el: 'Greek',
    he: 'Hebrew',
    ar: 'Arabic',
    'non-Latin': 'Non-English',
    es: 'Spanish',
    de: 'German',
    fr: 'French',
    pt: 'Portuguese',
    it: 'Italian',
    nl: 'Dutch',
    pl: 'Polish',
};
