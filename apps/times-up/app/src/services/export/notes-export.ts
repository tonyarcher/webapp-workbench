import type { Article } from '../../packages/core/types';
import { domainOf } from '../url';
import { stripTags } from '../../packages/util/text';

const MAX_EXPORT_CONTENT_CHARS = 500;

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

export function buildNotesExport(articles: Article[], options: NotesExportOptions): string {
    const { format, title } = options;
    const lines: string[] = [];
    lines.push(`# ${title}`);
    lines.push('');
    lines.push(`Exported ${articles.length} article${articles.length === 1 ? '' : 's'} from Times Up.`);
    lines.push('');
    for (const a of articles) {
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
    }
    return lines.join('\n');
}

export function downloadNotesExport(articles: Article[], format: NotesFormat, filename = 'times-up-export.md'): void {
    const content = buildNotesExport(articles, { format, title: 'Times Up Export' });
    const blob = new Blob([content], { type: 'text/markdown' });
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
