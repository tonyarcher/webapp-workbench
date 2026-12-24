export type Accent = 'vermilion' | 'cobalt' | 'emerald' | 'violet' | 'rose';

const STORAGE_KEY = 'times-up:accent';
const VALID: readonly Accent[] = ['vermilion', 'cobalt', 'emerald', 'violet', 'rose'];

export function getAccent(): Accent {
    const saved = (localStorage.getItem(STORAGE_KEY) ?? '') as Accent;
    return VALID.includes(saved) ? saved : 'vermilion';
}

export function applyAccent(accent: Accent): void {
    const root = document.documentElement;
    if (accent === 'vermilion') {
        delete root.dataset['accent'];
    } else {
        root.dataset['accent'] = accent;
    }
    localStorage.setItem(STORAGE_KEY, accent);
}

export function initAccent(): void {
    applyAccent(getAccent());
}
