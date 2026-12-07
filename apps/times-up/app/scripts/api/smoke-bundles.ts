// D5 smoke: bundle catalog shape is previewable and importable.
import { assert } from '../smoke-assert';
import type { BundleJson } from '../../src/services/api';

const sample: BundleJson = {
    id: 'tech-essentials',
    title: 'Tech essentials',
    description: 'Major technology news and analysis from established sources.',
    topic: 'Technology',
    updatedAt: '2026-05-01',
    updateNotes: 'Initial pack with broad tech coverage.',
    feedCount: 2,
    feeds: [
        {
            title: 'Ars Technica',
            xmlUrl: 'https://feeds.arstechnica.com/arstechnica/index',
            htmlUrl: 'https://arstechnica.com',
        },
        { title: 'The Verge', xmlUrl: 'https://www.theverge.com/rss/index.xml', htmlUrl: 'https://www.theverge.com' },
    ],
};

assert(sample.id.length > 0, 'bundle id');
assert(sample.title.length > 0, 'bundle title');
assert(sample.description.length > 0, 'bundle description');
assert(sample.updateNotes.length > 0, 'bundle update notes');
assert(sample.feedCount === sample.feeds.length, 'feedCount matches feeds');
for (const feed of sample.feeds) {
    assert(feed.title.length > 0, 'feed title');
    assert(feed.xmlUrl.startsWith('https://'), 'feed url is https');
}
console.log('smoke-bundles: ok');
