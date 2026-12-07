import '../test-setup';
import { expect } from '@esm-bundle/chai';
import styles from '../../src/web-components/article-list/article-list.css?inline';
import { cardRowTemplate } from '../../src/web-components/article-list/render/article-list-render';
import type { Article } from '../../src/packages/core/types';

const SETTLE_DELAY_MS = 200;

const article: Article = {
    id: 'a1',
    feedId: 'f1',
    title: 'A story',
    link: 'https://example.com/a1',
    guid: 'g1',
    summary: 'short summary',
    published: Date.now(),
    fetchedAt: Date.now(),
    read: 0,
    starred: false,
    popularity: 0,
    hot: 0,
};

function mount(node: Node): HTMLElement {
    const host = document.createElement('div');
    document.body.append(host);
    host.appendChild(node);
    return host;
}

describe('article-list card actions overlay (VIEW3)', () => {
    let host: HTMLElement | undefined;
    let style: HTMLStyleElement | undefined;

    beforeEach(() => {
        style = document.createElement('style');
        style.textContent = styles;
        document.head.append(style);
    });

    afterEach(() => {
        host?.remove();
        host = undefined;
        style?.remove();
        style = undefined;
    });

    it('places controls in a media overlay and keeps title row clean', () => {
        host = mount(
            cardRowTemplate(
                article,
                false,
                undefined,
                undefined,
                false,
                false,
                () => {},
                () => {},
                null,
            ),
        );

        const media = host.querySelector<HTMLElement>('.grid-card-media');
        const layer = media?.querySelector<HTMLElement>('.grid-card-actions');
        expect(layer).to.not.equal(null);
        expect(layer?.querySelector('.star')?.getAttribute('aria-label')).to.equal('Star');
        expect(layer?.querySelector('[aria-label="Not interesting"]')).to.not.equal(null);

        const titleRow = host.querySelector<HTMLElement>('.grid-card-title-row');
        expect(titleRow?.querySelector('.star')).to.equal(null);
        expect(titleRow?.querySelector('[aria-label="Not interesting"]')).to.equal(null);
    });

    it('reveals overlay controls on keyboard focus within the card', async () => {
        host = mount(
            cardRowTemplate(
                article,
                false,
                undefined,
                undefined,
                false,
                false,
                () => {},
                () => {},
                null,
            ),
        );

        const layer = host.querySelector<HTMLElement>('.grid-card-actions');
        const star = layer?.querySelector<HTMLElement>('.star');
        expect(getComputedStyle(layer!).opacity).to.equal('0');

        star?.focus();
        await new Promise((resolve) => setTimeout(resolve, SETTLE_DELAY_MS));
        expect(document.activeElement).to.equal(star);
        expect(getComputedStyle(layer!).opacity).to.equal('1');
    });
});
