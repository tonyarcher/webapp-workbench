// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readHighScore, writeHighScore } from './high-score';

const FIRST_SCORE = 120;
const BEST_SCORE = 240;
const LOWER_SCORE = 80;

beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
});

describe('high score', () => {
    it('starts at zero', () => {
        expect(readHighScore()).toBe(0);
    });

    it('keeps the best score only', () => {
        writeHighScore(FIRST_SCORE);
        writeHighScore(LOWER_SCORE);
        expect(readHighScore()).toBe(FIRST_SCORE);
        writeHighScore(BEST_SCORE);
        expect(readHighScore()).toBe(BEST_SCORE);
    });

    it('ignores bad stored values', () => {
        window.localStorage.setItem('coldwater:high-score:v1', 'not a number');
        expect(readHighScore()).toBe(0);
        window.localStorage.setItem('coldwater:high-score:v1', '-4');
        expect(readHighScore()).toBe(0);
    });

    it('survives a storage denial', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('denied');
        });
        expect(readHighScore()).toBe(0);
        expect(() => writeHighScore(10)).not.toThrow();
    });
});
