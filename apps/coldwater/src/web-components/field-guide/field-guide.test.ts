// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { SPECIES_LIST } from '../../core/data';
import { CwFieldGuide } from './field-guide';

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('field guide', () => {
    it('lists every fish card', async () => {
        const element = new CwFieldGuide();
        document.body.appendChild(element);
        await element.updateComplete;
        const cards = Array.from(element.renderRoot.querySelectorAll('.card'));
        expect(cards).toHaveLength(SPECIES_LIST.length);
        element.remove();
    });
});
