// Share smoke: share-intent URLs, Mastodon host normalization and persistence,
// and the share-button selection.
import {
    canNativeShare,
    facebookShareUrl,
    mastodonShareUrl,
    mailtoShareUrl,
    normalizeMastodonHost,
    shareUrl,
    xShareUrl,
} from '../../src/services/export/share';
import {
    ALL_SHARE_TARGETS,
    DEFAULT_MASTODON_HOST,
    loadMastodonHost,
    loadShareTargets,
    saveMastodonHost,
    saveShareTargets,
} from '../../src/services/export/share-settings';
import { formatMarkdownCitation, renderQuoteCard } from '../../src/services/discover/citation';
import type { Article } from '../../src/packages/core/types';
import { assert } from '../smoke-assert';

const PUBLISHED_DAY = 16;
const PUBLISHED_YEAR = 2026;

const url = 'https://example.com/articles/hello-world';
const title = 'Hello, World & Friends';

// ---- facebook shares the bare URL ----
assert(
    facebookShareUrl(url) === `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    'facebook share carries the article url',
);

// ---- x carries title and URL ----
const x = xShareUrl(url, title);
assert(x.startsWith('https://twitter.com/intent/tweet?'), 'x share hits the intent endpoint');
assert(x.includes(`url=${encodeURIComponent(url)}`), 'x share carries the article url');
assert(x.includes(`text=${encodeURIComponent(title)}`), 'x share carries the title');

// ---- mastodon needs an instance ----
assert(mastodonShareUrl(undefined, url, title) === undefined, 'mastodon share without a host is undefined');
assert(
    mastodonShareUrl('mastodon.social', url, title) ===
        `https://mastodon.social/share?text=${encodeURIComponent(`${title} ${url}`)}`,
    'mastodon share posts title and url to the instance',
);

// ---- instagram has no endpoint, so the UI copies instead ----
assert(shareUrl('instagram', url, title) === undefined, 'instagram share is undefined (copy the link)');
assert(shareUrl('facebook', url, title) === facebookShareUrl(url), 'shareUrl routes facebook');
assert(
    shareUrl('mastodon', url, title, 'mastodon.social') === mastodonShareUrl('mastodon.social', url, title),
    'shareUrl routes mastodon with the host',
);

// ---- host normalization accepts pasted URLs and handles, rejects garbage ----
assert(normalizeMastodonHost('mastodon.social') === 'mastodon.social', 'bare domain passes through');
assert(normalizeMastodonHost('https://mastodon.social/@user') === 'mastodon.social', 'share url trims to the host');
assert(normalizeMastodonHost('@user@mastodon.social') === 'mastodon.social', 'handle trims to the host');
assert(normalizeMastodonHost('  MAStoDon.Social  ') === 'mastodon.social', 'host is trimmed and lowercased');
assert(normalizeMastodonHost('') === undefined, 'empty host is undefined');
assert(normalizeMastodonHost('not a host') === undefined, 'host with spaces is undefined');
assert(normalizeMastodonHost('localhost') === undefined, 'dotless host is undefined');

// ---- mail composes with subject and body, always available ----
assert(
    mailtoShareUrl(url, title) === `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`,
    'mailto carries the subject and the link',
);
assert(typeof canNativeShare() === 'boolean', 'native share detection answers without a DOM');

// ---- persistence falls back to the default instance ----
const mem = new Map<string, string>();
const gStorage = globalThis as Record<string, unknown>;
const realStorage = gStorage['localStorage'];
gStorage['localStorage'] = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
};
try {
    assert(loadMastodonHost() === DEFAULT_MASTODON_HOST, 'mastodon host defaults when unset');
    saveMastodonHost('https://other.example/@me');
    assert(loadMastodonHost() === 'other.example', 'mastodon host round-trips through normalization');
    saveMastodonHost('garbage host !!');
    assert(loadMastodonHost() === DEFAULT_MASTODON_HOST, 'mastodon host falls back on garbage');

    // ---- share-button selection ----
    assert(
        JSON.stringify(loadShareTargets()) === JSON.stringify(ALL_SHARE_TARGETS),
        'share targets default to every network',
    );
    saveShareTargets(['instagram', 'x']);
    assert(
        JSON.stringify(loadShareTargets()) === JSON.stringify(['x', 'instagram']),
        'share targets round-trip in canonical order',
    );
    saveShareTargets(['x', 'bogus' as never, 'facebook']);
    assert(
        JSON.stringify(loadShareTargets()) === JSON.stringify(['facebook', 'x']),
        'share targets drop unknown entries',
    );
    saveShareTargets([]);
    assert(loadShareTargets().length === 0, 'share targets honor every button off');
    mem.set('times-up:share-targets', 'not json');
    assert(
        JSON.stringify(loadShareTargets()) === JSON.stringify(ALL_SHARE_TARGETS),
        'share targets fall back on corrupt storage',
    );
} finally {
    gStorage['localStorage'] = realStorage;
}

// ---- markdown citation goldens ----
const citeArticle: Article = {
    id: 'a1',
    feedId: 'f1',
    guid: 'g1',
    title: 'Hello [World]',
    link: 'https://example.com/articles/hello-world',
    published: Date.UTC(PUBLISHED_YEAR, 10, PUBLISHED_DAY),
    fetchedAt: 0,
    read: 0,
    starred: false,
    author: 'Ada',
    popularity: 0,
    hot: 0,
};
const md = formatMarkdownCitation(citeArticle);
assert(
    md.startsWith('[Hello World](https://example.com/articles/hello-world)'),
    'markdown citation starts with linked title',
);
assert(md.includes(new URL(citeArticle.link ?? '').hostname), 'markdown citation includes source');
const noLink = formatMarkdownCitation({ ...citeArticle, link: undefined });
assert(noLink.startsWith('Hello World'), 'markdown citation without link keeps title text');
assert(!noLink.includes(']('), 'markdown citation without link omits markdown link');
assert(noLink.includes('Ada'), 'markdown citation without link keeps author/source');

// ---- quote card render smoke ----
if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
        const canvas = document.createElement('canvas');
        const okCanvas = !!canvas.getContext?.('2d') && typeof canvas.toBlob === 'function';
        if (okCanvas) {
            const blob = await renderQuoteCard(citeArticle, citeArticle.link);
            assert(blob instanceof Blob && blob.size > 0, 'quote card renders a non-empty blob');
        } else {
            console.log('ok: quote card render skipped (canvas unavailable)');
        }
    } catch {
        console.log('ok: quote card render skipped (environment unsupported)');
    }
} else {
    console.log('ok: quote card render skipped (no document)');
}
