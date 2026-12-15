import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import type { Article } from '../../../src/packages/core/types';
import {
    loadUnmergedNormLinks,
    remergeNormLink,
    saveUnmergedNormLinks,
} from '../../../src/services/feeds/article-dedup';
import {
    ArticleDuplicatesState,
    buildDuplicatesLine,
} from '../../../src/web-components/article-view/content/article-view-duplicates';

const NORM_LINK = 'https://example.com/story';
const FLUSH_ROUNDS = 5;

function article(id: string, title: string, extra: Partial<Article> = {}): Article {
    return { id, title, link: NORM_LINK, normLink: NORM_LINK, ...extra } as unknown as Article;
}

describe('article view same-story duplicates (#246)', () => {
    afterEach(() => {
        remergeNormLink(NORM_LINK);
    });

    function makeState(currentId: () => string | null) {
        const opened: string[] = [];
        let paints = 0;
        const state = new ArticleDuplicatesState({
            articleId: currentId,
            paint: () => {
                paints += 1;
            },
            openMember: (id) => opened.push(id),
        });
        return { state, opened, paints: () => paints };
    }

    it('renders carried duplicates and opens members', () => {
        const canonical = article('a1', 'Canonical story', {
            duplicates: [article('a2', 'Same story elsewhere'), article('a3', 'Third report')],
        });
        const { state, opened } = makeState(() => 'a1');
        state.reset(canonical);
        expect(state.visible).to.equal(true);
        const roots = buildDuplicatesLine(state);
        const root = roots[0] as HTMLElement;
        expect(root.textContent).to.include('Merged from 3 sources');
        const toggle = root.querySelector<HTMLButtonElement>('.same-story-toggle');
        toggle?.click();
        const expanded = buildDuplicatesLine(state)[0] as HTMLElement;
        expect(expanded.textContent).to.include('Same story elsewhere');
        const memberButtons = Array.from(expanded.querySelectorAll<HTMLButtonElement>('.same-story-member'));
        memberButtons[0]?.click();
        expect(opened).to.deep.equal(['a2']);
    });

    it('unmerge suppresses the section and records the normLink', () => {
        const canonical = article('a1', 'Canonical story', {
            duplicates: [article('a2', 'Same story elsewhere')],
        });
        const { state } = makeState(() => 'a1');
        state.reset(canonical);
        state.toggle();
        state.unmerge();
        expect(loadUnmergedNormLinks().has('link:' + NORM_LINK)).to.equal(true);
        expect(loadUnmergedNormLinks().has(NORM_LINK)).to.equal(false);
        expect(buildDuplicatesLine(state)).to.deep.equal([]);
    });

    it('stays hidden when the story was already unmerged', () => {
        saveUnmergedNormLinks(new Set([NORM_LINK]));
        const canonical = article('a1', 'Canonical story', {
            duplicates: [article('a2', 'Same story elsewhere')],
        });
        const { state } = makeState(() => 'a1');
        state.reset(canonical);
        expect(state.visible).to.equal(false);
        expect(buildDuplicatesLine(state)).to.deep.equal([]);
    });

    it('unmerges a title-deduped group with no normLink', () => {
        const title = 'A very long shared headline here';
        const canonical = {
            id: 't1',
            title,
            duplicates: [{ id: 't2', title, link: 'https://other.example/x' }],
        } as unknown as Article;
        const { state } = makeState(() => 't1');
        state.reset(canonical);
        expect(state.visible).to.equal(true);
        state.toggle();
        state.unmerge();
        expect(loadUnmergedNormLinks().has('title:a very long shared headline here')).to.equal(true);
        expect(buildDuplicatesLine(state)).to.deep.equal([]);
    });

    it('hides the section after a direct-open lookup finds no alternates', async () => {
        const lone = article('a9', 'Only version of this story');
        const { state } = makeState(() => 'a9');
        state.reset(lone);
        for (let i = 0; i < FLUSH_ROUNDS; i++) await new Promise((resolve) => setTimeout(resolve, 0));
        expect(state.visible).to.equal(false);
        expect(buildDuplicatesLine(state)).to.deep.equal([]);
    });
    it('renders nothing without duplicates or a normLink', () => {
        const lone = { id: 'a9', title: 'Alone' } as unknown as Article;
        const { state } = makeState(() => 'a9');
        state.reset(lone);
        expect(buildDuplicatesLine(state)).to.deep.equal([]);
    });
});
