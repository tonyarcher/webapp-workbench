import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { formatNumberValue, parseNumbers } from '../../src/services/filters/numbers';
import { parseNumbersResponse } from '../../src/services/api/discover/api-numbers';
import { buildDisagreementsCard } from '../../src/web-components/storyline-view/storyline-view';

const EXPECTED_DISAGREEMENT_VALUE = 340000000000;
const EXPECTED_PERCENT_VALUE = 42;
const EXPECTED_LARGE_NUMBER = 365_000_000_000;

describe('parseNumbers (client mirror)', () => {
    it('normalizes currency scales like the server', () => {
        const hits = parseNumbers('A $365 billion investment was announced.');
        expect(hits.length).to.equal(1);
        expect(hits[0]?.value).to.equal(EXPECTED_LARGE_NUMBER);
        expect(hits[0]?.unit).to.equal('USD');
        expect(formatNumberValue(hits[0]!)).to.equal('365B USD');
    });

    it('parses percents and ignores bare numbers', () => {
        expect(parseNumbers('Rates rose 42% today')[0]?.value).to.equal(EXPECTED_PERCENT_VALUE);
        expect(formatNumberValue(parseNumbers('Rates rose 42% today')[0]!)).to.equal('42%');
        expect(parseNumbers('In 2026 the council met 12 times')).to.deep.equal([]);
    });

    it('dedupes repeated figures', () => {
        expect(parseNumbers('$5 million here and another $5 million there').length).to.equal(1);
    });
});

describe('parseNumbersResponse', () => {
    it('parses hits and disagreements, dropping malformed entries', () => {
        const parsed = parseNumbersResponse({
            numbers: [
                {
                    evidenceId: 'e1',
                    articleId: 'a1',
                    title: 'T',
                    publishedAt: 1000,
                    raw: '$365 billion',
                    value: 365000000000,
                    unit: 'USD',
                    sentence: 'S.',
                },
                { bad: true },
            ],
            disagreements: [
                {
                    clusterId: 'topic:1',
                    label: 'L',
                    unit: 'USD',
                    values: [{ value: 340000000000, articleIds: ['a2'], feedTitles: ['Other'] }],
                },
            ],
        });
        expect(parsed?.numbers.length).to.equal(1);
        expect(parsed?.disagreements[0]?.values[0]?.value).to.equal(EXPECTED_DISAGREEMENT_VALUE);
    });
});

describe('buildDisagreementsCard', () => {
    it('renders values with feeds and opens sources', () => {
        const opened: string[] = [];
        const card = buildDisagreementsCard(
            [
                {
                    clusterId: 'topic:1',
                    label: 'TSMC investment',
                    unit: 'USD',
                    values: [
                        { value: 340_000_000_000, articleIds: ['a2'], feedTitles: ['Other'] },
                        { value: 365_000_000_000, articleIds: ['a1'], feedTitles: ['Daily'] },
                    ],
                },
            ],
            (id) => opened.push(id),
        );
        expect(card?.querySelectorAll('.disagreement-value').length).to.equal(2);
        expect(card?.textContent).to.contain('365B USD');
        (card?.querySelector('.disagreement-open') as HTMLButtonElement).click();
        expect(opened).to.deep.equal(['a2']);
    });

    it('renders nothing when there are no disagreements', () => {
        expect(buildDisagreementsCard([], () => {})).to.equal(null);
    });
});
