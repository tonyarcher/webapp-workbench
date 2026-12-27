// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import './sl-theme-stories';
import type { SlThemeStories } from './sl-theme-stories';
import { getAccent } from '../../lib/theme/accent';
import { getTheme } from '../../lib/theme/theme';

const FLUSH_TICKS = 4;
const STORY_COUNT = 15;

beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-accent');
});

async function settled(): Promise<void> {
    for (let i = 0; i < FLUSH_TICKS; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('sl-theme-stories', () => {
    it('renders 15 theme/accent stories and applies a picked story', async () => {
        const el = document.createElement('sl-theme-stories') as SlThemeStories;
        document.body.appendChild(el);
        await settled();
        const stories = el.shadowRoot?.querySelectorAll('.story') ?? [];
        expect(stories.length).toBe(STORY_COUNT);
        const pick = stories[11] as HTMLButtonElement;
        pick.click();
        await settled();
        expect(getTheme()).toBe('oled');
        expect(getAccent()).toBe('moss');
        expect(pick.classList.contains('active')).toBe(true);
        el.remove();
    });
});
