// Reading progress smoke: save, restore, and completion clearing (C4).
import { assert } from '../smoke-assert';
import {
    clearReadingProgress,
    loadReadingProgress,
    READING_COMPLETE_FRACTION,
    saveReadingProgress,
} from '../../src/services/content/reading-progress';

const INVALID_PROGRESS_TIMESTAMP = 6000;
const OVERSIZED_READING_PROGRESS = 1.5;
const SIXTY_PERCENT_TIMESTAMP = 5000;
const SIXTY_PERCENT_READING_PROGRESS = 0.6;
const READING_COMPLETE_TIMESTAMP = 4000;
const HALF_PROGRESS_TIMESTAMP = 3000;
const HALF_READING_PROGRESS = 0.5;
const LOW_PROGRESS_TIMESTAMP = 2000;
const MINIMAL_READING_PROGRESS = 0.01;
const MID_ARTICLE_PROGRESS = 0.42;
const INITIAL_READING_TIMESTAMP = 1000;

if (typeof localStorage === 'undefined') {
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>)['localStorage'] = {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
    };
}

localStorage.removeItem('times-up:reading-progress');

saveReadingProgress('a1', MID_ARTICLE_PROGRESS, INITIAL_READING_TIMESTAMP);
assert(
    loadReadingProgress('a1') === MID_ARTICLE_PROGRESS,
    'reading progress saves and restores a mid-article fraction',
);

saveReadingProgress('a1', MINIMAL_READING_PROGRESS, LOW_PROGRESS_TIMESTAMP);
assert(loadReadingProgress('a1') === null, 'tiny progress is cleared instead of persisted');

saveReadingProgress('a2', HALF_READING_PROGRESS, HALF_PROGRESS_TIMESTAMP);
saveReadingProgress('a2', READING_COMPLETE_FRACTION, READING_COMPLETE_TIMESTAMP);
assert(loadReadingProgress('a2') === null, 'completion clears saved progress');

saveReadingProgress('a3', SIXTY_PERCENT_READING_PROGRESS, SIXTY_PERCENT_TIMESTAMP);
clearReadingProgress('a3');
assert(loadReadingProgress('a3') === null, 'clearReadingProgress removes saved progress');

saveReadingProgress('a4', -1, INVALID_PROGRESS_TIMESTAMP);
assert(loadReadingProgress('a4') === null, 'negative progress is not persisted');
saveReadingProgress('a4', OVERSIZED_READING_PROGRESS, INVALID_PROGRESS_TIMESTAMP);
assert(loadReadingProgress('a4') === null, 'over-complete progress is treated as completion and cleared');

console.log('smoke-reading-progress: ok');
