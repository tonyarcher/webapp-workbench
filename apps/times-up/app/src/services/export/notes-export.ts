import type { Article } from '../../packages/core/types';
import { domainOf } from '../url';
import { stripTags } from '../../packages/util/text';

const MAX_EXPORT_CONTENT_CHARS = 500;
const MAX_SLUG_CHARS = 60;
const UNDATED = 'undated';
const UNTITLED = 'untitled';

export type NotesFormat = 'obsidian' | 'notion' | 'bear' | 'generic';

/**
 * Escape for a YAML double-quoted scalar. Backslashes go first: escaping
 * quotes first would double-escape the backslash the quote escape adds.
 */
function escapeYamlDouble(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export interface NotesExportOptions {
    format: NotesFormat;
    title: string;
}

export interface NotesFile {
    path: string;
    content: string;
}

function articleSection(a: Article, format: NotesFormat): string[] {
    const lines: string[] = [];
    const link = a.link ? `[${a.title}](${a.link})` : a.title;
    const date = a.published ? new Date(a.published).toISOString().slice(0, 10) : '';
    const source = domainOf(a.link) || a.author || '';
    if (format === 'obsidian') {
        lines.push('---');
        lines.push(`title: "${escapeYamlDouble(a.title)}"`);
        if (source) lines.push(`source: ${source}`);
        if (date) lines.push(`date: ${date}`);
        if (a.link) lines.push(`url: ${a.link}`);
        lines.push('tags: [times-up]');
        lines.push('---');
        lines.push('');
    }
    lines.push(`## ${a.title}`);
    lines.push('');
    if (source || date) lines.push(`*${[source, date].filter(Boolean).join(' · ')}*`);
    if (a.link) lines.push(`\n${link}`);
    lines.push('');
    if (a.summary) lines.push(a.summary);
    if (a.content) lines.push(stripTags(a.content).slice(0, MAX_EXPORT_CONTENT_CHARS));
    lines.push('');
    if (format === 'bear') lines.push('#times-up #reading');
    lines.push('');
    return lines;
}

export function buildNotesExport(articles: Article[], options: NotesExportOptions): string {
    const { format, title } = options;
    const lines: string[] = [];
    lines.push(`# ${title}`);
    lines.push('');
    lines.push(`Exported ${articles.length} article${articles.length === 1 ? '' : 's'} from Times Up.`);
    lines.push('');
    for (const a of articles) lines.push(...articleSection(a, format));
    return lines.join('\n');
}

/** Vault layout: an index linking one dated file per article.
 *
 *   index.md
 *   2026-11-01-hello-world-again.md
 *   undated-untitled.md
 *
 * Filenames are `<published-date>-<title-slug>.md` (undated/untitled
 * fallbacks), suffixed -2, -3... on collision. Drop the folder into an
 * Obsidian vault (or any markdown notebook) as-is. */
export function buildNotesFiles(articles: Article[], options: NotesExportOptions): NotesFile[] {
    const used = new Set<string>();
    const files: NotesFile[] = [];
    const indexLines: string[] = [
        `# ${options.title}`,
        '',
        `Exported ${articles.length} article${articles.length === 1 ? '' : 's'} from Times Up.`,
        '',
        '## Articles',
        '',
    ];
    for (const article of articles) {
        const path = uniqueFileName(article, used);
        const content = articleSection(article, options.format).join('\n');
        files.push({ path, content });
        indexLines.push(`- [${article.title}](${path})`);
    }
    const index: NotesFile = { path: 'index.md', content: indexLines.join('\n') };
    return [index, ...files];
}

function uniqueFileName(article: Article, used: Set<string>): string {
    const base = `${datePrefix(article.published)}-${slugify(article.title)}`;
    let candidate = `${base}.md`;
    let seen = 1;
    while (used.has(candidate)) {
        seen += 1;
        candidate = `${base}-${seen}.md`;
    }
    used.add(candidate);
    return candidate;
}

function datePrefix(published: number): string {
    if (!published) return UNDATED;
    const date = new Date(published);
    return Number.isNaN(date.getTime()) ? UNDATED : date.toISOString().slice(0, 10);
}

function slugify(title: string): string {
    const slug = title
        .toLowerCase()
        .match(/[a-z0-9]+/g)
        ?.join('-')
        .slice(0, MAX_SLUG_CHARS)
        .replace(/-+$/, '');
    return slug || UNTITLED;
}

function downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

export function downloadNotesExport(articles: Article[], format: NotesFormat, filename = 'times-up-export.md'): void {
    const content = buildNotesExport(articles, { format, title: 'Times Up Export' });
    downloadBlob(new Blob([content], { type: 'text/markdown' }), filename);
}

/** One-tap vault archive: index.md plus one dated file per article, zipped. */
export function downloadNotesArchive(articles: Article[], format: NotesFormat, filename = 'times-up-vault.zip'): void {
    const files = buildNotesFiles(articles, { format, title: 'Times Up Export' });
    const entries: ZipEntry[] = files.map((file) => ({ name: file.path, content: file.content }));
    downloadBlob(new Blob([zipStored(entries)], { type: 'application/zip' }), filename);
}

export interface ZipEntry {
    name: string;
    content: string;
}

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_HEADER = 0x06054b50;
const VERSION = 20;
const FLAG_UTF8 = 0x0800;
const METHOD_STORED = 0;
const DOS_TIME = 0;
const DOS_DATE = 0x21; // 1980-01-01
const MAX_U32 = 0xffffffff;

const CRC_VALUES = 256;
const CRC_BITS = 8;
const CRC_POLYNOMIAL = 0xedb88320;
const CRC_TABLE = buildCrcTable();

function buildCrcTable(): Uint32Array {
    const table = new Uint32Array(CRC_VALUES);
    for (let n = 0; n < CRC_VALUES; n += 1) {
        let c = n;
        for (let k = 0; k < CRC_BITS; k += 1) c = c & 1 ? CRC_POLYNOMIAL ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
}

export function crc32(data: Uint8Array): number {
    let crc = 0xffffffff;
    for (const byte of data) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

/** Serialize entries as a stored-method zip archive. Throws on absurd sizes. */
export function zipStored(files: ZipEntry[]): Uint8Array<ArrayBuffer> {
    const encoder = new TextEncoder();
    const chunks: Array<Uint8Array<ArrayBuffer>> = [];
    const central: Array<Uint8Array<ArrayBuffer>> = [];
    let offset = 0;
    for (const file of files) {
        const nameBytes = encoded(encoder, file.name);
        const dataBytes = encoded(encoder, file.content);
        if (offset > MAX_U32 || dataBytes.length > MAX_U32) throw new Error('archive too large');
        const crc = crc32(dataBytes);
        const local = concat([
            u32le(LOCAL_HEADER),
            u16le(VERSION),
            u16le(FLAG_UTF8),
            u16le(METHOD_STORED),
            u16le(DOS_TIME),
            u16le(DOS_DATE),
            u32le(crc),
            u32le(dataBytes.length),
            u32le(dataBytes.length),
            u16le(nameBytes.length),
            u16le(0),
            nameBytes,
        ]);
        chunks.push(local, dataBytes);
        central.push(centralRecord(nameBytes, crc, dataBytes.length, offset));
        offset += local.length + dataBytes.length;
    }
    const centralSize = central.reduce((sum, record) => sum + record.length, 0);
    const end = concat([
        u32le(END_HEADER),
        u16le(0),
        u16le(0),
        u16le(files.length),
        u16le(files.length),
        u32le(centralSize),
        u32le(offset),
        u16le(0),
    ]);
    return concat([...chunks, ...central, end]);
}

function encoded(encoder: TextEncoder, text: string): Uint8Array<ArrayBuffer> {
    return encoder.encode(text) as Uint8Array<ArrayBuffer>;
}

function centralRecord(
    nameBytes: Uint8Array<ArrayBuffer>,
    crc: number,
    size: number,
    offset: number,
): Uint8Array<ArrayBuffer> {
    return concat([
        u32le(CENTRAL_HEADER),
        u16le(VERSION),
        u16le(VERSION),
        u16le(FLAG_UTF8),
        u16le(METHOD_STORED),
        u16le(DOS_TIME),
        u16le(DOS_DATE),
        u32le(crc),
        u32le(size),
        u32le(size),
        u16le(nameBytes.length),
        u16le(0),
        u16le(0),
        u16le(0),
        u16le(0),
        u32le(0),
        u32le(offset),
        nameBytes,
    ]);
}

const BYTE_MASK = 0xff;
const BYTE_SHIFT = 8;
const WORD_SHIFT = 16;
const TOP_SHIFT = 24;

function u16le(value: number): Uint8Array<ArrayBuffer> {
    return new Uint8Array([value & BYTE_MASK, (value >>> BYTE_SHIFT) & BYTE_MASK]);
}

function u32le(value: number): Uint8Array<ArrayBuffer> {
    return new Uint8Array([
        value & BYTE_MASK,
        (value >>> BYTE_SHIFT) & BYTE_MASK,
        (value >>> WORD_SHIFT) & BYTE_MASK,
        (value >>> TOP_SHIFT) & BYTE_MASK,
    ]);
}

function concat(parts: Array<Uint8Array<ArrayBuffer>>): Uint8Array<ArrayBuffer> {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}
