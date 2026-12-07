import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { buildEvidenceSection, type EvidenceTrayHost } from '../../src/web-components/board-view/board-view-evidence';
import { caseFileToMarkdown } from '../../src/services/export/case-file';
import type { BoardEvidencePin } from '../../src/packages/core/types';

const pin: BoardEvidencePin = {
    id: 'p1',
    boardId: 'b1',
    articleId: 'a1',
    articleTitle: 'Big Story',
    feedTitle: 'Daily News',
    link: 'https://example.com/a1',
    evidenceId: 'f1',
    kind: 'figure',
    text: 'Revenue rose 42% last year.',
    note: 'Key number',
    addedAt: 1000,
    sortOrder: 0,
};

describe('board evidence tray', () => {
    function stubHost(
        pins: BoardEvidencePin[],
    ): EvidenceTrayHost & { removed: BoardEvidencePin[]; saved: Array<{ pin: BoardEvidencePin; note: string }> } {
        const removed: BoardEvidencePin[] = [];
        const saved: Array<{ pin: BoardEvidencePin; note: string }> = [];
        return {
            pins,
            onPinDragStart: () => {},
            onPinDrop: () => {},
            onRemovePin: (p) => removed.push(p),
            onSavePinNote: (p, note) => saved.push({ pin: p, note }),
            removed,
            saved,
        };
    }

    it('renders kind, source, and verbatim text for each pin', () => {
        const section = buildEvidenceSection(stubHost([pin]));
        expect(section.querySelector('.evidence-kind')?.textContent).to.equal('Figure');
        expect(section.querySelector('.evidence-source')?.textContent).to.equal('Big Story · Daily News');
        expect(section.querySelector('.evidence-text')?.textContent).to.equal('Revenue rose 42% last year.');
        expect((section.querySelector('.evidence-note') as HTMLTextAreaElement).value).to.equal('Key number');
    });

    it('shows the empty state with no pins', () => {
        const section = buildEvidenceSection(stubHost([]));
        expect(section.querySelector('.evidence-empty')).to.not.equal(null);
        expect(caseFileToMarkdown({ title: 'Board', entries: [], pins: [] })).to.not.contain('Evidence tray');
    });

    it('exports pins as ordered markdown with note and link', () => {
        const joined = caseFileToMarkdown({ title: 'Board', entries: [], pins: [pin] });
        expect(joined).to.contain('## Evidence tray');
        expect(joined).to.contain('> Revenue rose 42% last year.');
        expect(joined).to.contain('*Figure from Big Story (Daily News) — https://example.com/a1*');
        expect(joined).to.contain('**Note:**');
        expect(joined).to.contain('Key number');
    });

    it('removing a pin delegates to the host', () => {
        const host = stubHost([pin]);
        const section = buildEvidenceSection(host);
        (section.querySelector('.evidence-pin .btn.danger') as HTMLButtonElement).click();
        expect(host.removed.map((x) => x.id)).to.deep.equal(['p1']);
    });
});
