import '../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    handleHighlightSelection,
    wrapArticleHighlights,
    type ArticleHighlightHost,
} from '../../src/web-components/article-view/content/article-view-highlights';
import type { ArticleHighlight } from '../../src/packages/core/types';

function highlight(overrides: Partial<ArticleHighlight> = {}): ArticleHighlight {
    return {
        id: 'h1',
        articleId: 'a1',
        quote: 'brave new world',
        prefix: 'Alpha ',
        suffix: ' today',
        color: 'yellow',
        note: null,
        createdAt: 1000,
        ...overrides,
    };
}

describe('article highlights', () => {
    it('wraps a quote spanning inline elements across text nodes', () => {
        const container = document.createElement('div');
        container.innerHTML = '<p>Alpha <em>brave</em> new world today</p>';
        wrapArticleHighlights(container, [highlight()]);
        const marks = [...container.querySelectorAll('mark.hl')];
        expect(marks.length).to.equal(2);
        expect(container.textContent).to.equal('Alpha brave new world today');
    });

    it('captures selection context over the full text including existing marks', () => {
        const host = document.createElement('div');
        host.innerHTML =
            '<div class="content"><p>Hash rates rose. <mark class="hl hl-yellow">Hash rates fell.</mark> Hash rates held steady.</p></div>';
        document.body.appendChild(host);
        const container = host.querySelector('.content') as HTMLElement;
        const paragraphs = container.querySelectorAll('p');
        // Select "Hash rates held" in the plain text after the existing mark.
        const textNodes: Text[] = [];
        const walk = (node: Node): void => {
            if (node.nodeType === Node.TEXT_NODE) textNodes.push(node as Text);
            else for (const child of node.childNodes) walk(child);
        };
        walk(paragraphs[0]!);
        const target = textNodes.find((node) => node.data.includes('Hash rates held'));
        expect(target).to.not.equal(undefined);
        const range = document.createRange();
        const at = target!.data.indexOf('Hash rates held');
        range.setStart(target!, at);
        range.setEnd(target!, at + 'Hash rates held'.length);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);

        const fakeHost = {
            article: { id: 'a1' },
            articleHighlights: [],
            activeHighlightId: null,
            pendingAnchor: null,
            highlightDraft: '',
            highlightBarOpen: false,
            root: host,
            paint: () => undefined,
        } as unknown as ArticleHighlightHost;
        handleHighlightSelection(fakeHost);

        host.remove();
        expect(fakeHost.pendingAnchor?.quote).to.equal('Hash rates held');
        expect(fakeHost.pendingAnchor?.prefix).to.contain('Hash rates fell.');
    });

    it('wraps overlapping highlights with nested coverage intact', () => {
        const container = document.createElement('div');
        container.innerHTML = '<p>Alpha brave new world today end</p>';
        wrapArticleHighlights(container, [
            highlight({ id: 'h1', quote: 'brave new world', prefix: 'Alpha ', suffix: ' today end' }),
            highlight({ id: 'h2', quote: 'new world today', prefix: 'brave ', suffix: ' end' }),
        ]);
        const firstMarks = [...container.querySelectorAll('mark[data-hl-id="h1"]')];
        expect(firstMarks.map((mark) => mark.textContent).join('')).to.equal('brave new world');
        expect(container.textContent).to.equal('Alpha brave new world today end');
    });

    it('keeps a fully contained highlight clickable as the innermost mark', () => {
        const container = document.createElement('div');
        container.innerHTML = '<p>Alpha brave new world today end</p>';
        wrapArticleHighlights(container, [
            highlight({ id: 'outer', quote: 'brave new world today', prefix: 'Alpha ', suffix: ' end' }),
            highlight({ id: 'inner', quote: 'new world', prefix: 'brave ', suffix: ' today end' }),
        ]);
        const innerText = container.querySelector('mark[data-hl-id="inner"]');
        expect(innerText?.textContent).to.equal('new world');
        expect(innerText?.closest('mark')?.dataset['hlId']).to.equal('inner');
        expect(container.querySelector('mark[data-hl-id="outer"]')?.textContent).to.equal('brave new world today');
    });
});
