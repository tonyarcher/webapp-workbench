import type { HighlightNoteEntry } from '../../packages/core/types';

/** Portable markdown export of every highlight, grouped by article. */
export function notesToMarkdown(notes: HighlightNoteEntry[]): string {
    if (!notes.length) return '# Notes\n';
    const lines: string[] = ['# Notes', ''];
    let currentArticleId: string | null = null;
    for (const note of notes) {
        if (note.articleId !== currentArticleId) {
            currentArticleId = note.articleId;
            lines.push(`## ${note.articleTitle}`, '');
        }
        const source = note.feedTitle ? ` (${note.feedTitle})` : '';
        lines.push(`> ${note.quote.replace(/\n/g, ' ')}${source}`);
        const meta = note.note ? `${note.color} — ${note.note}` : note.color;
        lines.push(`> ${meta}`, '');
    }
    return `${lines.join('\n')}\n`;
}
