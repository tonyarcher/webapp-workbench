import './test-setup';
import { expect } from '@esm-bundle/chai';
import styles from '../src/web-components/article-list/article-list.css?inline';
import { cardRowTemplate } from '../src/web-components/article-list/article-list-render';
import type { Article } from '../src/types';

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

describe('article-list card cursor (VIEW2)', () => {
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

    it('shows hand cursor only on real targets and not on dead space', () => {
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
        const body = host.querySelector<HTMLElement>('.grid-card-body');
        const summary = host.querySelector<HTMLElement>('.grid-card-summary');
        const meta = host.querySelector<HTMLElement>('.meta');
        const title = host.querySelector<HTMLElement>('.title-open');
        const action = host.querySelector<HTMLElement>('.card-action');

        expect(getComputedStyle(media!).cursor).to.equal('pointer');
        expect(getComputedStyle(title!).cursor).to.equal('pointer');
        expect(getComputedStyle(action!).cursor).to.equal('pointer');

        for (const el of [body!, summary!, meta!]) {
            expect(getComputedStyle(el).cursor).to.not.equal('pointer');
        }
    });

    it('does not open the article when clicking card body dead space', () => {
        let opened = 0;
        host = mount(
            cardRowTemplate(
                article,
                false,
                undefined,
                undefined,
                false,
                false,
                () => {},
                () => {
                    opened += 1;
                },
                null,
            ),
        );

        host.querySelector<HTMLElement>('.grid-card-summary')?.click();
        expect(opened).to.equal(0);

        host.querySelector<HTMLElement>('.grid-card-media')?.click();
        expect(opened).to.equal(1);

        host.querySelector<HTMLElement>('.title-open')?.click();
        expect(opened).to.equal(2);
    });
});
