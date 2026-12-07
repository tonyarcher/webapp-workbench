import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { detectCorrection } from '../../src/services/filters/corrections';

const MAX_CORRECTION_MATCH_LENGTH = 80;
const LONG_TITLE_LENGTH = 120;

describe('detectCorrection goldens', () => {
    it('retraction beats a correction word in the same title', () => {
        expect(detectCorrection({ title: 'Correction: city retracts marathon claim' })?.kind).to.equal('retraction');
    });

    it('story withdrawn is a retraction', () => {
        expect(detectCorrection({ title: 'Briefing', summary: 'This story has been withdrawn.' })?.kind).to.equal(
            'retraction',
        );
    });

    it('correction in summary', () => {
        const hit = detectCorrection({
            title: 'Turnout figures',
            summary: 'An earlier report misstated the total. Correction: the figure was 42.',
        });
        expect(hit?.kind).to.equal('correction');
        expect(hit?.label).to.equal('Correction');
    });

    it('clarification via editor’s note beats update phrase', () => {
        const hit = detectCorrection({
            title: 'Policy explainer',
            summary: "Editor's note: this article was updated to clarify the timeline.",
        });
        expect(hit?.kind).to.equal('clarification');
    });

    it('update prefix and has-been-updated phrase', () => {
        expect(detectCorrection({ title: 'Update: rates hold steady' })?.kind).to.equal('update');
        expect(
            detectCorrection({ title: 'Match report', summary: 'This article has been updated with the final score.' })
                ?.kind,
        ).to.equal('update');
    });

    it('priority applies across fields', () => {
        const hit = detectCorrection({
            title: 'Correction issued on turnout figures',
            summary: 'The paper will retract the endorsement story tomorrow.',
        });
        expect(hit?.kind).to.equal('retraction');
    });

    it('negatives stay quiet', () => {
        expect(detectCorrection({ title: 'Updated forecast: rain all weekend' })).to.equal(null);
        expect(detectCorrection({ title: 'Troops withdrawn from border region' })).to.equal(null);
        expect(
            detectCorrection({
                title: 'City council approves budget',
                summary: 'The vote was 7-2 after a long debate.',
            }),
        ).to.equal(null);
        expect(
            detectCorrection({
                title: 'Marathon route announced',
                summary: 'Runners will pass the corrected course map booth.',
            }),
        ).to.equal(null);
        expect(
            detectCorrection({
                title: 'Convoy arrives',
                summary: 'Escorted by military corrections officers, the van reached the warehouse.',
            }),
        ).to.equal(null);
        expect(
            detectCorrection({
                title: 'Spec Q2',
                summary: 'The third edition clarifies Q2 scope and updates requirements.',
            }),
        ).to.equal(null);
    });

    it('returns the matched phrase capped at 80 chars', () => {
        const hit = detectCorrection({ title: 'Correction: ' + 'x'.repeat(LONG_TITLE_LENGTH) });
        expect(hit?.matched.length ?? 0).to.be.lessThanOrEqual(MAX_CORRECTION_MATCH_LENGTH);
    });
});
