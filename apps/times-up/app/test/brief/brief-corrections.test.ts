import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { buildCorrectionsCard } from '../../src/web-components/brief-view/brief-corrections';
import type { CorrectionRow } from '../../src/services/api/articles/api-corrections';

const row: CorrectionRow = {
    articleId: 'a1',
    title: 'City retracts marathon claim',
    feedTitle: 'Daily News',
    kind: 'retraction',
    matched: 'retracts',
    snippet: '…the city retracts the earlier claim…',
    publishedAt: Date.parse('2026-12-05T12:00:00Z'),
};

describe('brief corrections card', () => {
    it('renders kind badge, title, snippet, and meta', () => {
        const opened: CorrectionRow[] = [];
        const card = buildCorrectionsCard({ corrections: [row], onOpenCorrection: (r) => opened.push(r) });
        expect(card?.querySelector('.correction-kind')?.textContent).to.equal('Retracted');
        expect(card?.querySelector('.correction-snippet')?.textContent).to.contain('retracts the earlier claim');
        expect(card?.querySelector('.correction-meta')?.textContent).to.contain('Daily News');
        (card?.querySelector('.correction-title') as HTMLButtonElement).click();
        expect(opened.map((r) => r.articleId)).to.deep.equal(['a1']);
    });

    it('renders nothing when there are no corrections', () => {
        expect(buildCorrectionsCard({ corrections: [], onOpenCorrection: () => {} })).to.equal(null);
    });
});
