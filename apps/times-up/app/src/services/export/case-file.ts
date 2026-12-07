import type { BoardEntry, BoardEvidencePin } from '../../packages/core/types';
import { safeHttpUrl } from '../url';

/** Everything a case file exports: the board's rows and its pinned evidence. */
export interface CaseFile {
    title: string;
    entries: BoardEntry[];
    pins: BoardEvidencePin[];
}

const KIND_LABELS: Readonly<Record<string, string>> = { figure: 'Figure', quote: 'Quote' };
const HTML_ESCAPES: Readonly<Record<string, string>> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

function kindLabel(kind: string): string {
    return KIND_LABELS[kind] ?? 'Evidence';
}

function plural(count: number, one: string, many: string): string {
    return count === 1 ? one : many;
}

/** Escape text before it becomes markup; untrusted titles and notes reach both exports. */
export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

function safeLink(link: string | undefined): string | undefined {
    return safeHttpUrl(link);
}

/**
 * Portable markdown for one board. Markers are structural only: every quote
 * and figure keeps its verbatim text and stable evidence id, so a citation
 * still resolves after the file leaves the app.
 */
export function caseFileToMarkdown(file: CaseFile): string {
    const lines: string[] = ['# Board case file', '', `${file.title}`, ''];
    lines.push(`Exported ${file.entries.length} pinned article${plural(file.entries.length, '', 's')}.`, '');
    for (const entry of file.entries) lines.push(...entryLines(entry));
    lines.push(...evidenceLines(file.pins));
    return `${lines.join('\n')}\n`;
}

function entryLines(entry: BoardEntry): string[] {
    const lines: string[] = [`## ${entry.title}`, ''];
    if (entry.feedTitle) lines.push(`*Source: ${entry.feedTitle}*`);
    const link = safeLink(entry.link);
    if (link) lines.push(`*Link: ${link}*`);
    if (entry.feedTitle || link) lines.push('');
    if (entry.note) lines.push('**Note:**', entry.note, '');
    if (entry.summary) lines.push(entry.summary);
    lines.push('', '---', '');
    return lines;
}

function evidenceLines(pins: BoardEvidencePin[]): string[] {
    if (pins.length === 0) return [];
    const lines: string[] = ['## Evidence tray', ''];
    for (const pin of pins) {
        for (const part of pin.text.split('\n')) lines.push(`> ${part}`);
        lines.push('');
        const from = pin.feedTitle ? `${pin.articleTitle} (${pin.feedTitle})` : pin.articleTitle;
        const link = safeLink(pin.link);
        lines.push(`*${kindLabel(pin.kind)} from ${from}${link ? ` — ${link}` : ''}*`);
        lines.push('', `\`${pin.evidenceId}\``);
        if (pin.note) lines.push('', '**Note:**', pin.note);
        lines.push('', '---', '');
    }
    return lines;
}

/** The same case file as a printable, self-contained HTML document. */
export function caseFileToHtml(file: CaseFile): string {
    const body = [
        `<header><h1>${escapeHtml(file.title)}</h1>`,
        `<p class="meta">Exported ${file.entries.length} pinned article${plural(file.entries.length, '', 's')}.`,
        '</p></header>',
        '<main>',
        ...file.entries.map(entryHtml),
        evidenceHtml(file.pins),
        '</main>',
    ];
    return [
        '<!doctype html>',
        '<html lang="en"><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        `<title>${escapeHtml(file.title)}</title>`,
        `<style>${CASE_FILE_CSS}</style>`,
        '</head><body>',
        ...body,
        '</body></html>',
        '',
    ].join('\n');
}

const CASE_FILE_CSS =
    'body{font:16px/1.55 system-ui,sans-serif;margin:2rem auto;max-width:46rem;color:#18202a;padding:0 1rem}' +
    'h1{font-size:1.7rem;margin:0 0 .2rem}h2{font-size:1.25rem;margin:2rem 0 .4rem}' +
    '.meta,figcaption{color:#5b6673;font-size:.9rem}a{color:#0b5cad}' +
    'article{border-bottom:1px solid #d9dee4;padding-bottom:1rem}' +
    'figure{margin:1rem 0;padding-left:1rem;border-left:3px solid #d9dee4}' +
    'blockquote{margin:.3rem 0;font-style:italic}code{font-size:.85em;color:#5b6673}' +
    '.note{background:#f4f6f8;padding:.4rem .6rem;border-radius:4px}' +
    '@media print{body{margin:0;max-width:none}a{color:inherit}}';

function entryHtml(entry: BoardEntry): string {
    const parts = [`<article id="entry-${escapeHtml(entry.id)}">`, `<h2>${escapeHtml(entry.title)}</h2>`];
    const link = safeLink(entry.link);
    const meta = [
        entry.feedTitle ? escapeHtml(entry.feedTitle) : '',
        link ? `<a href="${escapeHtml(link)}">${escapeHtml(link)}</a>` : '',
    ]
        .filter(Boolean)
        .join(' · ');
    if (meta) parts.push(`<p class="meta">${meta}</p>`);
    if (entry.note) parts.push(`<p class="note">${escapeHtml(entry.note)}</p>`);
    if (entry.summary) parts.push(`<p>${escapeHtml(entry.summary)}</p>`);
    parts.push('</article>');
    return parts.join('\n');
}

function evidenceHtml(pins: BoardEvidencePin[]): string {
    if (pins.length === 0) return '';
    const items = pins.map((pin) => {
        const from = pin.feedTitle ? `${pin.articleTitle} (${pin.feedTitle})` : pin.articleTitle;
        const link = safeLink(pin.link);
        const citation = [
            escapeHtml(kindLabel(pin.kind)) + ' from ' + escapeHtml(from),
            link ? `<a href="${escapeHtml(link)}">${escapeHtml(link)}</a>` : '',
            `<code>${escapeHtml(pin.evidenceId)}</code>`,
        ]
            .filter(Boolean)
            .join(' · ');
        const note = pin.note ? `<p class="note">${escapeHtml(pin.note)}</p>` : '';
        return `<figure id="evidence-${escapeHtml(pin.evidenceId)}"><blockquote>${escapeHtml(pin.text)}</blockquote><figcaption>${citation}</figcaption>${note}</figure>`;
    });
    return ['<section class="evidence"><h2>Evidence tray</h2>', ...items, '</section>'].join('\n');
}
