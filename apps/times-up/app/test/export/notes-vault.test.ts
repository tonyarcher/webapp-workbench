import '../test-setup';
import { expect } from '@esm-bundle/chai';
import type { Article } from '../../src/packages/core/types';
import { buildNotesExport, buildNotesFiles, zipStored } from '../../src/services/export/notes-export';

const LONG_TITLE_REPEAT = 200;
const MAX_PATH_LENGTH = 80;
const PUBLISHED_MS = Date.parse('2026-11-01T00:00:00Z');
const FETCHED_MS = Date.parse('2026-11-02T00:00:00Z');

function article(overrides: Partial<Article> = {}): Article {
    return {
        id: 'a1',
        feedId: 'f1',
        guid: 'g1',
        title: 'Hello, World! Again',
        link: 'https://example.com/post-1',
        author: 'Ada',
        summary: 'A summary.',
        content: '<p>Body text</p>',
        published: PUBLISHED_MS,
        fetchedAt: FETCHED_MS,
        read: 0,
        starred: false,
        popularity: 0,
        hot: 0,
        ...overrides,
    };
}

describe('notes vault layout', () => {
    it('builds dated slug files plus an index', () => {
        const files = buildNotesFiles([article()], { format: 'obsidian', title: 'My Export' });
        expect(files.map((f) => f.path)).to.deep.equal(['index.md', '2026-11-01-hello-world-again.md']);
        expect(files[0]?.content).to.contain('[Hello, World! Again](2026-11-01-hello-world-again.md)');
        expect(files[1]?.content).to.contain('title: "Hello, World! Again"');
        expect(files[1]?.content).to.contain('## Hello, World! Again');
    });

    it('dedupes colliding filenames', () => {
        const files = buildNotesFiles([article(), article({ id: 'a2', guid: 'g2' })], {
            format: 'generic',
            title: 'T',
        });
        expect(files.map((f) => f.path)).to.deep.equal([
            'index.md',
            '2026-11-01-hello-world-again.md',
            '2026-11-01-hello-world-again-2.md',
        ]);
    });

    it('natural numeric slug does not collide with dedupe suffix', () => {
        const titles = ['foo', 'foo 2', 'foo'];
        const articles = titles.map((title, i) => article({ id: `a${i}`, guid: `g${i}`, title }));
        const files = buildNotesFiles(articles, { format: 'generic', title: 'T' });
        expect(files.map((f) => f.path)).to.deep.equal([
            'index.md',
            '2026-11-01-foo.md',
            '2026-11-01-foo-2.md',
            '2026-11-01-foo-3.md',
        ]);
    });

    it('falls back for undated and untitled articles', () => {
        const files = buildNotesFiles([article({ title: '!!!', published: 0 })], { format: 'generic', title: 'T' });
        expect(files[1]?.path).to.equal('undated-untitled.md');
    });

    it('caps long slugs', () => {
        const files = buildNotesFiles([article({ title: 'x'.repeat(LONG_TITLE_REPEAT) })], {
            format: 'generic',
            title: 'T',
        });
        expect(files[1]?.path.length).to.be.lessThan(MAX_PATH_LENGTH);
        expect(files[1]?.path.startsWith('2026-11-01-')).to.equal(true);
    });

    it('combined export is unchanged', () => {
        const combined = buildNotesExport([article()], { format: 'obsidian', title: 'My Export' });
        expect(combined).to.contain('# My Export');
        expect(combined).to.contain('Exported 1 article from Times Up.');
    });
});

describe('stored zip writer', () => {
    const BYTE_P = 0x50;
    const BYTE_K = 0x4b;
    const LOCAL_SIG = 0x04034b50;
    const CENTRAL_SIG = 0x02014b50;
    const END_SIG = 0x06054b50;
    const NAME_LEN_AT = 26;
    const SIZE_AT = 18;
    const DATA_AT = 30;
    const END_RECORD_SIZE = 22;
    const END_COUNT_AT = 10;
    const END_CENTRAL_AT = 16;
    const EXPECTED_ENTRIES = 2;
    function u32(bytes: Uint8Array, at: number): number {
        return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(at, true);
    }

    function u16(bytes: Uint8Array, at: number): number {
        return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(at, true);
    }

    it('writes local headers, payloads, and a central directory', () => {
        const zip = zipStored([
            { name: 'index.md', content: '# Hi\n' },
            { name: 'a.md', content: 'body' },
        ]);
        expect(zip[0]).to.equal(BYTE_P);
        expect(zip[1]).to.equal(BYTE_K);
        expect(u32(zip, 0)).to.equal(LOCAL_SIG);
        const nameLen = u16(zip, NAME_LEN_AT);
        expect(new TextDecoder().decode(zip.slice(DATA_AT, DATA_AT + nameLen))).to.equal('index.md');
        const size = u32(zip, SIZE_AT);
        expect(new TextDecoder().decode(zip.slice(DATA_AT + nameLen, DATA_AT + nameLen + size))).to.equal('# Hi\n');
        const eocd = zip.length - END_RECORD_SIZE;
        expect(u32(zip, eocd)).to.equal(END_SIG);
        expect(u16(zip, eocd + END_COUNT_AT)).to.equal(EXPECTED_ENTRIES);
        const centralAt = u32(zip, eocd + END_CENTRAL_AT);
        expect(u32(zip, centralAt)).to.equal(CENTRAL_SIG);
    });

    it('handles empty file list and unicode names', () => {
        const empty = zipStored([]);
        expect(empty.length).to.equal(END_RECORD_SIZE);
        const zip = zipStored([{ name: 'café.md', content: 'héllo' }]);
        expect(u32(zip, 0)).to.equal(LOCAL_SIG);
    });
});
