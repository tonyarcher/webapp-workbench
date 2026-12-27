// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api/auth', () => ({
    getAccessToken: vi.fn(async () => 'test-token' as string | null),
    refreshTokens: vi.fn(async () => null as string | null),
}));

import './sl-settings-view';
import '../theme-stories/sl-theme-stories';
import type { SlSettingsView } from './sl-settings-view';
import { getAccent } from '../../lib/theme/accent';
import { getTheme } from '../../lib/theme/theme';
import { getQueryClient } from '../../lib/api/queryClient';

const FLUSH_TICKS = 4;
const ACCENT_COUNT = 5;
const PLUM_INDEX = 2;
const STORY_COUNT = 15;

beforeEach(() => {
    getQueryClient().clear();
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-accent');
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } })),
    );
});

async function settled(): Promise<void> {
    for (let i = 0; i < FLUSH_TICKS; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('sl-settings-view appearance', () => {
    it('renders theme, accent swatches, and story gallery, and syncs active state', async () => {
        const el = document.createElement('sl-settings-view') as SlSettingsView;
        document.body.appendChild(el);
        await settled();
        const root = el.shadowRoot;
        const select = root?.querySelector('#sl-theme-select') as HTMLSelectElement | null;
        const swatches = root?.querySelectorAll('.accent-opt') ?? [];
        const gallery = root?.querySelector('sl-theme-stories');
        expect(select).not.toBeNull();
        expect(swatches.length).toBe(ACCENT_COUNT);
        expect(gallery).not.toBeNull();
        expect(gallery?.shadowRoot?.querySelectorAll('.story').length).toBe(STORY_COUNT);

        if (select) {
            select.value = 'light';
            select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        await settled();
        expect(document.documentElement.getAttribute('data-theme')).toBe('light');
        expect(getTheme()).toBe('light');

        (swatches[PLUM_INDEX] as HTMLButtonElement).click();
        await settled();
        expect(getAccent()).toBe('plum');
        expect(document.documentElement.dataset['accent']).toBe('plum');
        expect(swatches[PLUM_INDEX]?.classList.contains('active')).toBe(true);
        expect(gallery?.shadowRoot?.querySelector('.story.active')?.getAttribute('data-story-accent')).toBe('plum');

        const oledStory = gallery?.shadowRoot?.querySelector('[data-story-theme="oled"]') as HTMLButtonElement | null;
        oledStory?.click();
        await settled();
        expect(getTheme()).toBe('oled');
        expect(select?.value).toBe('oled');
        el.remove();
        vi.unstubAllGlobals();
    });
});
