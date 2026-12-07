import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { caseFileToHtml, caseFileToMarkdown, escapeHtml } from '../../src/services/export/case-file';
import type { BoardEntry, BoardEvidencePin } from '../../src/packages/core/types';

const ADDED_AT = 1_700_000_000_000;

function entry(overrides: Partial<BoardEntry> = {}): BoardEntry {
    return {
        id: 'e1',
        articleId: 'a1',
        feedTitle: 'Daily News',
        title: 'Harbor plan approved',
        link: 'https://news.example/harbor',
        summary: 'The council approved the plan.',
        note: 'Read before the vote',
        addedAt: ADDED_AT,
        ...overrides,
    };
}

function pin(overrides: Partial<BoardEvidencePin> = {}): BoardEvidencePin {
    return {
        id: 'p1',
        boardId: 'b1',
        articleId: 'a1',
        articleTitle: 'Harbor plan approved',
        feedTitle: 'Daily News',
        link: 'https://news.example/harbor',
        evidenceId: 'stable-evidence-id',
        kind: 'quote',
        text: 'The mayor said the harbor plan would cost 3.4 billion dollars.',
        note: 'Budget line',
        addedAt: ADDED_AT,
        ...overrides,
    };
}

describe('case file export', () => {
    it('keeps the citation and the stable evidence id in markdown', () => {
        const markdown = caseFileToMarkdown({ title: 'Harbor', entries: [entry()], pins: [pin()] });
        expect(markdown).to.include('## Harbor plan approved');
        expect(markdown).to.include('*Source: Daily News*');
        expect(markdown).to.include('*Link: https://news.example/harbor*');
        expect(markdown).to.include('> The mayor said');
        expect(markdown).to.include('`stable-evidence-id`');
        expect(markdown).to.include('**Note:**');
    });

    it('drops an unsafe link from markdown but keeps the row', () => {
        const markdown = caseFileToMarkdown({
            title: 'Harbor',
            entries: [entry({ link: 'javascript:alert(1)' })],
            pins: [],
        });
        expect(markdown).to.include('## Harbor plan approved');
        expect(markdown).not.to.include('javascript:');
        expect(markdown).to.include('Exported 1 pinned article.');
    });

    it('states an empty board without an evidence tray', () => {
        const markdown = caseFileToMarkdown({ title: 'Harbor', entries: [], pins: [] });
        expect(markdown).to.include('Exported 0 pinned articles.');
        expect(markdown).not.to.include('Evidence tray');
    });

    it('escapes untrusted text in the formatted document', () => {
        const html = caseFileToHtml({
            title: '<script>alert(1)</script>',
            entries: [entry({ title: '<img onerror=alert(1)>', summary: 'A & B', note: '<b>bold</b>' })],
            pins: [pin({ text: '<script>steal()</script>' })],
        });
        expect(html).not.to.include('<script>alert(1)</script>');
        expect(html).not.to.include('<img onerror');
        expect(html).not.to.include('<script>steal()</script>');
        expect(html).to.include('&lt;script&gt;alert(1)&lt;/script&gt;');
        expect(html).to.include('A &amp; B');
        expect(html).to.include('&lt;b&gt;bold&lt;/b&gt;');
    });

    it('keeps a safe citation link and drops an unsafe one', () => {
        const html = caseFileToHtml({
            title: 'Harbor',
            entries: [entry()],
            pins: [pin({ link: 'javascript:alert(1)' })],
        });
        expect(html).to.include('<a href="https://news.example/harbor">');
        expect(html).not.to.include('javascript:');
    });

    it('anchors each pinned slice by its evidence id', () => {
        const html = caseFileToHtml({ title: 'Harbor', entries: [], pins: [pin()] });
        expect(html).to.include('<figure id="evidence-stable-evidence-id">');
        expect(html).to.include('<code>stable-evidence-id</code>');
        expect(html).to.include('Quote from Harbor plan approved (Daily News)');
    });

    it('escapes each reserved character exactly once', () => {
        expect(escapeHtml('&<>"\'')).to.equal('&amp;&lt;&gt;&quot;&#39;');
    });
});
