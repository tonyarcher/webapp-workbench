// Browser-render extraction: pure parent-side sanitize and srcdoc builder.
import { assert } from '../smoke-assert';

const OVER_TITLE_CHARS = 400;
const OVER_LINK_CHARS = 2100;
const OVER_SUMMARY_CHARS = 1200;

{
    const { sanitizeRenderedItems } = await import('../../src/services/rendering/render-client.js');
    const page = 'https://example.com/blog';
    const good = {
        type: 'timesup-render-items',
        items: [
            { title: 'One', link: 'https://example.com/one', summary: 'first' },
            { title: 'Two', link: '/two', summary: 'second' },
        ],
    };
    const items = sanitizeRenderedItems(good, page);
    assert(items.length === 2, 'sanitize keeps two valid items');
    assert(items[0]?.link === 'https://example.com/one', 'sanitize keeps absolute links');
    assert(items[1]?.link === 'https://example.com/two', 'sanitize resolves relative links against the page');

    assert(sanitizeRenderedItems({ type: 'other', items: [] }, page).length === 0, 'sanitize drops wrong message type');
    assert(sanitizeRenderedItems(null, page).length === 0, 'sanitize drops non-object payloads');
    assert(
        sanitizeRenderedItems({ type: 'timesup-render-items', items: 'nope' }, page).length === 0,
        'sanitize drops non-array items',
    );

    const mixed = sanitizeRenderedItems(
        {
            type: 'timesup-render-items',
            items: [
                { title: '  ', link: 'https://example.com/blank' },
                { title: 'No link' },
                { title: 'Bad proto', link: 'ftp://example.com/x' },
                { title: 'Dup', link: 'https://example.com/dup' },
                { title: 'Dup again', link: 'https://example.com/dup' },
                { title: 'Good', link: 'https://example.com/good' },
            ],
        },
        page,
    );
    assert(mixed.length === 2, 'sanitize skips blank titles, missing and non-http links, and dedupes');
    assert(mixed[0]?.title === 'Dup', 'sanitize keeps the first of a deduped pair');

    const long = sanitizeRenderedItems(
        {
            type: 'timesup-render-items',
            items: [
                {
                    title: 'x'.repeat(OVER_TITLE_CHARS),
                    link: `https://example.com/${'y'.repeat(OVER_LINK_CHARS)}`,
                    summary: 'z'.repeat(OVER_SUMMARY_CHARS),
                },
            ],
        },
        page,
    );
    assert(long.length === 0, 'sanitize drops an oversized non-http-resolvable link');
}

{
    const { buildSrcdocHtml } = await import('../../src/services/rendering/render-bridge.js');
    const raw =
        '<html><head><script>window.__data=[1]</script></head><body><article><a href="/a">A</a></article></body></html>';
    const srcdoc = buildSrcdocHtml(raw, 'https://example.com/blog', 'article', 'test-nonce-1');
    assert(srcdoc.includes('<base href="https://example.com/blog">'), 'srcdoc injects a base tag');
    assert(srcdoc.includes('window.__data'), 'srcdoc preserves page scripts for rendering');
    assert(srcdoc.includes('timesup-render-items'), 'srcdoc embeds the collection bridge');
    assert(srcdoc.includes('parent.postMessage'), 'bridge posts to the parent window');
    assert(!srcdoc.includes('allow-same-origin'), 'bridge never requests same-origin privileges');
    assert(srcdoc.includes('test-nonce-1'), 'bridge embeds the per-render nonce');
    assert(srcdoc.includes('done: true'), 'bridge marks its quiet-period post as done');
}
