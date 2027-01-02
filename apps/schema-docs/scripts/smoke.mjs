// Pure smoke tests for apps/schema-docs/render.mjs (no filesystem or network).
import assert from 'node:assert/strict';
import { escapeHtml, graphPayload, renderDbPage, renderRootIndex } from '../render.mjs';

const schema = {
    tables: [
        {
            name: 'public.articles',
            columns: [
                { name: 'id', type: 'text', nullable: false },
                { name: 'title', type: 'text', nullable: false },
            ],
            constraints: [{ type: 'PRIMARY KEY', columns: ['id'] }],
        },
    ],
    relations: [{ table: 'public.articles', parent_table: 'public.users', cardinality: 'zero_or_one' }],
};
const artifacts = new Set(['public.articles.md', 'public.articles.svg', 'schema.svg', 'README.md', 'schema.json']);
const page = renderDbPage('times_up', schema, artifacts);

assert.equal(escapeHtml('<a&"\'>'), '&lt;a&amp;&quot;&#39;&gt;');
assert.match(page, /src="\/schemas\/times_up\/schema\.svg"/);
assert.match(page, /src="\/schemas\/times_up\/public\.articles\.svg"/);
assert.match(page, /src="\/schemas\/explorer\.js"/);
assert.match(page, /id="graph-data"/);
assert.match(page, /<img class="diagram"/);
assert.match(page, /<img class="thumb"/);
assert.ok(!page.includes('<base '), 'no base tag shifts relative URLs');

const payload = JSON.parse(graphPayload(schema).replaceAll('\\u003c', '<'));
assert.equal(payload.tables[0].short, 'articles');
assert.deepEqual(payload.tables[0].pk, ['id']);
assert.equal(payload.relations[0].to, 'public.users');

const root = renderRootIndex(['users', 'times_up']);
assert.match(root, /href="\/schemas\/times_up\/"/);
assert.ok(root.indexOf('times_up') < root.indexOf('users'), 'root index is sorted');

console.log('ok: schema-docs renderer');
