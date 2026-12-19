// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { CwFishArt } from './fish-art';

describe('fish art', () => {
    it('renders a decorative svg for the default fish', async () => {
        const element = new CwFishArt();
        document.body.appendChild(element);
        await element.updateComplete;
        const svg = element.renderRoot.querySelector('svg');
        expect(svg).not.toBeNull();
        expect(svg?.getAttribute('aria-hidden')).toBe('true');
        element.remove();
    });
});
