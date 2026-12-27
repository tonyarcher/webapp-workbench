import '../setup';
import { expect } from '@esm-bundle/chai';
import '../../src/web-components/wire-view/wire-view';
import { post, settle } from '../helpers';
import { queryClient, serversKey } from '../../src/query/query';

const FIRST_PAGE = 1;
const SECOND_PAGE = 2;
const THIRD_PAGE = 3;
const FOURTH_ID = 4;
const FIFTH_ID = 5;
const TOTAL_AFTER_SCROLL = 5;
const PICK_POST_ID = 99;
const PICK_UPVOTES = 1;
const NO_DOWNVOTES = 0;
const MAX_SETTLE_ATTEMPTS = 50;
const SIGNED_IN_CARD_COUNT = 5;
const FED_TAIL_COUNT = 4;

function makePost(id: number, name?: string) {
    return post(id, { name: name ?? `Wire post ${id}` });
}

describe('eb-wire-view', () => {
    it('merges Times Up picks into the wire', async () => {
        const view = document.createElement('eb-wire-view') as any;
        view.instance = 'example.com';
        view.software = 'lemmy';
        const OriginalIO = (globalThis as any).IntersectionObserver;
        (globalThis as any).IntersectionObserver = class {
            observe() {}
            disconnect() {}
            unobserve() {}
        };
        view.fetchPage = async () => ({
            items: [
                makePost(FIRST_PAGE),
                makePost(SECOND_PAGE),
                makePost(THIRD_PAGE),
                makePost(FOURTH_ID),
                makePost(FIFTH_ID),
            ],
            page: FIRST_PAGE,
            rawCount: TOTAL_AFTER_SCROLL,
        });
        view.fetchContext = async () => null;
        const pick = makePost(PICK_POST_ID, 'Pick story here');
        pick.extras['source'] = 'times-up';
        pick.counts = { ...pick.counts, upvotes: PICK_UPVOTES, downvotes: NO_DOWNVOTES };
        pick.group = null;
        pick.linkUrl = 'https://reuters.example/story';
        view.fetchPicks = async () => [pick];
        document.body.appendChild(view);
        await settle();
        await settle();
        await settle();
        await settle();
        (globalThis as any).IntersectionObserver = OriginalIO;
        let text = view.shadowRoot?.textContent ?? '';
        for (let attempt = 0; attempt < MAX_SETTLE_ATTEMPTS && !text.includes('Pick story here'); attempt++) {
            await settle();
            text = view.shadowRoot?.textContent ?? '';
        }
        expect(text).to.contain('Pick story here');
        expect(text).to.contain('Times Up');
        const pickLink = [...(view.shadowRoot?.querySelectorAll('a.wire-text-link') ?? [])].find((node) =>
            node.textContent?.includes('Pick story here'),
        ) as HTMLAnchorElement | undefined;
        expect(pickLink?.getAttribute('href')).to.equal('https://reuters.example/story');
        const articleButton = [...(view.shadowRoot?.querySelectorAll('a.wire-article-link') ?? [])].find((node) =>
            node.getAttribute('href')?.includes('reuters'),
        ) as HTMLAnchorElement | undefined;
        expect(articleButton?.getAttribute('href')).to.equal('https://reuters.example/story');
        expect(text).to.contain('Wire post 1');
        const titles = [...(view.shadowRoot?.querySelectorAll('.wire-text') ?? [])].map((node: any) =>
            node.textContent?.trim(),
        );
        const pickIndex = titles.findIndex((title: string) => title.includes('Pick story here'));
        expect(pickIndex).to.be.greaterThan(0);
        expect(pickIndex).to.be.lessThan(titles.length - 1);
        view.remove();
    });

    it('makes Times Up picks primary for signed-in readers with a fediverse tail', async () => {
        const view = document.createElement('eb-wire-view') as any;
        view.instance = 'example.com';
        view.software = 'lemmy';
        view.signedInOverride = true;
        const OriginalIO = (globalThis as any).IntersectionObserver;
        (globalThis as any).IntersectionObserver = class {
            observe() {}
            disconnect() {}
            unobserve() {}
        };
        view.fetchPage = async () => ({
            items: [
                makePost(FIRST_PAGE),
                makePost(SECOND_PAGE),
                makePost(THIRD_PAGE),
                makePost(FOURTH_ID),
                makePost(FIFTH_ID),
            ],
            page: FIRST_PAGE,
            rawCount: TOTAL_AFTER_SCROLL,
        });
        view.fetchContext = async () => null;
        const pick = makePost(PICK_POST_ID, 'Pick story here');
        pick.extras['source'] = 'times-up';
        pick.group = null;
        view.fetchPicks = async () => [pick];
        document.body.appendChild(view);
        await settle();
        await settle();
        await settle();
        await settle();
        (globalThis as any).IntersectionObserver = OriginalIO;
        let cards: any[] = [];
        for (let attempt = 0; attempt < MAX_SETTLE_ATTEMPTS && cards.length < SIGNED_IN_CARD_COUNT; attempt++) {
            await settle();
            cards = [...(view.shadowRoot?.querySelectorAll('.wire-card') ?? [])];
        }
        const text = view.shadowRoot?.textContent ?? '';
        expect(text).to.contain('Pick story here');
        expect(cards.length).to.equal(SIGNED_IN_CARD_COUNT);
        expect(cards[0].textContent).to.contain('Pick story here');
        const fedCount = cards.filter((card) => card.textContent?.includes('Wire post')).length;
        expect(fedCount).to.equal(FED_TAIL_COUNT);
        view.remove();
    });

    it('renders the source picker and fetches from all selected sources', async () => {
        queryClient.setQueryData<any[]>(serversKey, [
            { host: 'lemmy.world', name: 'Lemmy World', software: 'lemmy', addedAt: 1, lastUsedAt: 2 },
            { host: 'mast.example', name: 'Mast Example', software: 'mastodon', addedAt: 1, lastUsedAt: 1 },
        ]);
        const fetched: string[] = [];
        const view = document.createElement('eb-wire-view') as any;
        view.instance = 'example.com';
        view.software = 'lemmy';
        view.sources = [
            { id: 'lemmy.world', instance: 'lemmy.world', software: 'lemmy', auth: '', label: 'lemmy' },
            { id: 'mast.example', instance: 'mast.example', software: 'mastodon', auth: 'tok', label: 'mastodon' },
        ];
        const OriginalIO = (globalThis as any).IntersectionObserver;
        (globalThis as any).IntersectionObserver = class {
            observe() {}
            disconnect() {}
            unobserve() {}
        };
        view.fetchContext = async () => null;
        view.fetchPicks = async () => [];
        view.fetchProxyPage = async (source: any) => {
            fetched.push(source.instance);
            return { items: [makePost(10 + fetched.length)], page: 1, rawCount: 1, nextCursor: null };
        };
        document.body.appendChild(view);
        await settle();
        await settle();
        await settle();
        (globalThis as any).IntersectionObserver = OriginalIO;
        const picker = view.shadowRoot?.querySelector('eb-wire-sources') as any;
        expect(picker).to.not.equal(null);
        expect(picker.hidden).to.equal(true);
        const toggle = view.shadowRoot?.querySelector('.wire-accounts-toggle') as HTMLButtonElement | null;
        toggle?.click();
        await settle();
        expect(picker.hidden).to.equal(false);
        expect(picker.shadowRoot?.querySelectorAll('.wire-source-option').length).to.equal(2);
        expect(fetched.sort().join(',')).to.equal('lemmy.world,mast.example');
        const cards = view.shadowRoot?.querySelectorAll('.wire-card').length ?? 0;
        expect(cards).to.equal(2);
        view.remove();
        queryClient.clear();
    });

    it('previews body text and expands without a body to source and time', async () => {
        const view = document.createElement('eb-wire-view') as any;
        view.instance = 'example.com';
        view.software = 'lemmy';
        const OriginalIO = (globalThis as any).IntersectionObserver;
        (globalThis as any).IntersectionObserver = class {
            observe() {}
            disconnect() {}
            unobserve() {}
        };
        view.fetchPage = async () => ({
            items: [
                post(1, { name: 'Headline', body: 'Detailed body text for the excerpt.' }),
                post(2, { name: 'No body headline', url: null, linkUrl: null }),
            ],
            page: FIRST_PAGE,
            rawCount: 2,
        });
        view.fetchContext = async () => null;
        view.fetchPicks = async () => [];
        document.body.appendChild(view);
        await settle();
        await settle();
        await settle();
        await settle();
        (globalThis as any).IntersectionObserver = OriginalIO;
        const text = view.shadowRoot?.textContent ?? '';
        expect(text).to.contain('Detailed body text for the excerpt.');
        expect(view.shadowRoot?.querySelector('.wire-excerpt')?.textContent).to.equal(
            'Detailed body text for the excerpt.',
        );
        const cards = [...(view.shadowRoot?.querySelectorAll('.wire-card') ?? [])] as HTMLElement[];
        const noBodyCard = cards.find((card) => card.textContent?.includes('No body headline'));
        const expand = noBodyCard?.querySelector('.wire-expand') as HTMLButtonElement | null;
        expand?.click();
        await settle();
        await settle();
        const updated = [...(view.shadowRoot?.querySelectorAll('.wire-card') ?? [])] as HTMLElement[];
        const expandedCard = updated.find((card) => card.textContent?.includes('No body headline'));
        const fullBody = expandedCard?.querySelector('.wire-full-body')?.textContent ?? '';
        expect(fullBody).to.contain('alice');
        expect(fullBody).to.not.contain('http');
        view.remove();
    });

    it('lazily generates a Sloup verse from the first loaded feeds', async () => {
        const view = document.createElement('eb-wire-view') as any;
        view.instance = 'example.com';
        view.software = 'lemmy';
        const OriginalIO = (globalThis as any).IntersectionObserver;
        (globalThis as any).IntersectionObserver = class {
            observe() {}
            disconnect() {}
            unobserve() {}
        };
        view.fetchPage = async () => ({
            items: [makePost(1, 'Mayor raises bus fares again'), makePost(2, 'Mastodon users post cat memes')],
            page: 1,
            rawCount: 2,
            nextCursor: null,
        });
        view.fetchContext = async () => null;
        view.fetchPicks = async () => [];
        document.body.appendChild(view);
        await settle();
        await settle();
        const verse = view.shadowRoot?.querySelector('eb-wire-verse') as any;
        expect(verse).to.not.equal(null);
        verse.reset();
        verse.idleDelay = 0;
        verse.statusProbe = async () => 'readily';
        verse.generate = async (prompt: string, system: string) => {
            expect(prompt).to.contain('Mayor raises bus fares again');
            expect(system).to.contain('aggressive');
            return 'Fares go up, the buses stay late\nThe wire writes the obituary of the state';
        };
        verse.sources = view.items;
        await settle();
        await settle();
        (globalThis as any).IntersectionObserver = OriginalIO;
        expect(verse.shadowRoot?.querySelector('.wire-verse-body')?.textContent).to.contain('obituary');
        view.remove();
    });

    it('hides the Sloup verse when the browser model is unavailable', async () => {
        const view = document.createElement('eb-wire-view') as any;
        view.instance = 'example.com';
        view.software = 'lemmy';
        const OriginalIO = (globalThis as any).IntersectionObserver;
        (globalThis as any).IntersectionObserver = class {
            observe() {}
            disconnect() {}
            unobserve() {}
        };
        view.fetchPage = async () => ({ items: [makePost(1)], page: 1, rawCount: 1, nextCursor: null });
        view.fetchContext = async () => null;
        view.fetchPicks = async () => [];
        document.body.appendChild(view);
        await settle();
        await settle();
        const verse = view.shadowRoot?.querySelector('eb-wire-verse') as any;
        verse.reset();
        verse.idleDelay = 0;
        verse.statusProbe = async () => 'unsupported';
        verse.sources = view.items;
        await settle();
        await settle();
        (globalThis as any).IntersectionObserver = OriginalIO;
        expect(verse.shadowRoot?.querySelector('.wire-verse')?.hidden).to.equal(true);
        view.remove();
    });

    it('keeps the verse available after an empty first page and resets on refresh', async () => {
        const view = document.createElement('eb-wire-view') as any;
        view.instance = 'example.com';
        view.software = 'lemmy';
        const OriginalIO = (globalThis as any).IntersectionObserver;
        (globalThis as any).IntersectionObserver = class {
            observe() {}
            disconnect() {}
            unobserve() {}
        };
        view.fetchPage = async () => ({ items: [], page: 1, rawCount: 0, nextCursor: null });
        view.fetchContext = async () => null;
        view.fetchPicks = async () => [];
        document.body.appendChild(view);
        await settle();
        await settle();
        const verse = view.shadowRoot?.querySelector('eb-wire-verse') as any;
        verse.reset();
        verse.idleDelay = 0;
        verse.statusProbe = async () => {
            throw new Error('probe down');
        };
        verse.sources = [makePost(1)];
        await settle();
        await settle();
        expect(verse.shadowRoot?.querySelector('.wire-verse')?.hidden).to.equal(true);
        view.refresh();
        await settle();
        (globalThis as any).IntersectionObserver = OriginalIO;
        expect(view.doneVerse).to.equal(false);
        view.remove();
    });
});
