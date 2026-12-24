import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { keywordPreferenceScoreMap, renderKeywordPill } from '../../src/web-components/keyword-pill/keyword-pill';
import { loadKeywordPreferences } from '../../src/services/storage/keyword-preferences';
import { cardRowTemplate } from '../../src/web-components/article-list/render/rows/article-list-row-card';
import type { Article } from '../../src/packages/core/types';

const PREFS_KEY = 'times-up:keyword-preferences:v1';
const ONE_HOUR_MS = 3_600_000;
const CORNER_COUNT = 4;
const CARD_KEYWORD_COUNT = 3;
const CARD_CORNER_COUNT = CARD_KEYWORD_COUNT * CORNER_COUNT;

const article: Article = {
    id: 'a1',
    feedId: 'f1',
    title: 'Quantum chips reshape the grid',
    link: 'https://example.test/a1',
    guid: 'g1',
    summary: 'Quantum chips and grid storage reshape energy markets.',
    published: Date.now() - ONE_HOUR_MS,
    fetchedAt: Date.now(),
    read: 0,
    starred: false,
    popularity: 0,
    hot: 0,
};

describe('keyword pill handles', () => {
    beforeEach(() => localStorage.removeItem(PREFS_KEY));
    afterEach(() => document.body.replaceChildren());

    it('renders four corner handles that save volume and spin', () => {
        const pill = renderKeywordPill('quantum');
        document.body.append(pill);
        const corners = pill.querySelectorAll<HTMLButtonElement>('button.keyword-corner');
        expect(corners.length).to.equal(CORNER_COUNT);
        expect(corners[0]!.getAttribute('aria-label')).to.equal('More quantum, positive');
        expect(corners[1]!.getAttribute('aria-label')).to.equal('Less quantum, positive');
        expect(corners[2]!.getAttribute('aria-label')).to.equal('More quantum, negative');
        expect(corners[3]!.getAttribute('aria-label')).to.equal('Less quantum, negative');
        corners[3]!.click();
        const pref = loadKeywordPreferences().find((p) => p.key === 'quantum');
        expect(pref?.volume).to.equal('less');
        expect(pref?.spin).to.equal('negative');
        expect(pill.getAttribute('data-volume')).to.equal('less');
        expect(pill.getAttribute('data-spin')).to.equal('negative');
    });

    it('scores learned preferences into the top-term map', () => {
        renderKeywordPill('quantum').querySelector<HTMLButtonElement>('button.keyword-corner.tl')!.click();
        expect(keywordPreferenceScoreMap()['quantum']).to.be.greaterThan(0);
    });

    it('shows top 3 key terms on a card below the headline', () => {
        const card = cardRowTemplate(
            article,
            false,
            undefined,
            undefined,
            false,
            false,
            () => {},
            () => {},
            'A long body excerpt.',
        );
        document.body.append(card);
        const pills = card.querySelectorAll('.card-keywords .keyword-pill');
        expect(pills.length).to.equal(CARD_KEYWORD_COUNT);
        const words = [...pills].map((pill) => pill.querySelector('span')?.textContent ?? '');
        expect(words.some((word) => /quantum|chips|grid|storage/i.test(word))).to.equal(true);
        expect(words).not.to.include('according');
        expect(card.querySelectorAll('.card-keywords button.keyword-corner').length).to.equal(CARD_CORNER_COUNT);
    });
});
