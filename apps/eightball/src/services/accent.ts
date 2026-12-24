export type Accent = 'gold' | 'cobalt' | 'emerald' | 'violet' | 'rose';

const STORAGE_KEY = 'eightball:accent';
const VALID: readonly Accent[] = ['gold', 'cobalt', 'emerald', 'violet', 'rose'];

export function getAccent(): Accent {
    const saved = (localStorage.getItem(STORAGE_KEY) ?? '') as Accent;
    return VALID.includes(saved) ? saved : 'gold';
}

export function applyAccent(accent: Accent): void {
    const root = document.documentElement;
    if (accent === 'gold') {
        delete root.dataset['accent'];
    } else {
        root.dataset['accent'] = accent;
    }
    localStorage.setItem(STORAGE_KEY, accent);
}

export function initAccent(): void {
    applyAccent(getAccent());
}
