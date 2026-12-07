const SAMPLE_MAX_CHARS = 500;
const LATIN_MAJORITY_RATIO = 0.5;
export function detectLanguage(text: string): string {
    const sample = text.slice(0, SAMPLE_MAX_CHARS);
    if (!sample) return 'en';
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
    return 'en';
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
};
