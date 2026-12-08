import { isSnapshotArticle } from '../../../services/syncing/saved-queue';
import { fetchArticleNote, saveArticleNote, NoteConflictError } from '../../../services/syncing/notes-sync';
import { el } from '../chrome/article-view-dom';
import type { Article } from '../../../packages/core/types';

const NOTE_FIELD_ROWS = 4;

/** Note state and handlers the section builder reads. */
export interface ArticleNoteHost {
    articleNoteBody: string;
    articleNoteStatus: string;
    articleNoteConflict: string | null;
    onArticleNoteInput(value: string): void;
    onSaveArticleNote(): void;
    onUseServerNote(): void;
    onKeepMineNote(): void;
}

function conflictBox(host: ArticleNoteHost): HTMLElement {
    const box = el('div', 'note-conflict');
    box.appendChild(el('p', undefined, 'This note changed on another device:'));
    box.appendChild(el('blockquote', undefined, host.articleNoteConflict ?? ''));
    const actions = el('div', 'note-conflict-actions');
    const server = el('button', 'btn', 'Use server note');
    server.addEventListener('click', () => host.onUseServerNote());
    const mine = el('button', 'btn primary', 'Keep mine');
    mine.addEventListener('click', () => host.onKeepMineNote());
    actions.append(server, mine);
    box.appendChild(actions);
    return box;
}

/** Your-note editor at the end of the article; synced across devices. */
export function buildNoteSection(host: ArticleNoteHost, a: Article): Node[] {
    if (isSnapshotArticle(a)) return [];
    const section = el('section', 'article-note');
    section.setAttribute('aria-label', 'Your note');
    section.appendChild(el('h2', undefined, 'Your note'));
    const field = el('textarea', 'note-input') as HTMLTextAreaElement;
    field.rows = NOTE_FIELD_ROWS;
    field.placeholder = 'Add a note…';
    field.setAttribute('aria-label', 'Your note');
    field.value = host.articleNoteBody;
    field.addEventListener('input', () => host.onArticleNoteInput(field.value));
    field.addEventListener('blur', () => host.onSaveArticleNote());
    section.appendChild(field);
    if (host.articleNoteConflict !== null) section.appendChild(conflictBox(host));
    if (host.articleNoteStatus) section.appendChild(el('p', 'note-status', host.articleNoteStatus));
    return [section];
}

/** Host surface the note actions read and update on the component. */
export interface ArticleNoteActionHost extends ArticleNoteHost {
    article: Article | null;
    articleNoteSavedBody: string;
    articleNoteUpdatedAt: number;
    articleNoteConflictUpdatedAt: number;
    isConnected: boolean;
    paint(): void;
}

export function resetArticleNoteState(host: ArticleNoteActionHost): void {
    host.articleNoteBody = '';
    host.articleNoteSavedBody = '';
    host.articleNoteStatus = '';
    host.articleNoteUpdatedAt = 0;
    host.articleNoteConflict = null;
    host.articleNoteConflictUpdatedAt = 0;
}

export async function refreshArticleNote(host: ArticleNoteActionHost): Promise<void> {
    const id = host.article?.id;
    if (!id) return;
    let note;
    try {
        note = await fetchArticleNote(id);
    } catch {
        // No note loaded; saving still works and surfaces its own error.
        return;
    }
    if (!host.isConnected || host.article?.id !== id) return;
    // Never clobber text the reader already typed (or a surfaced conflict)
    // with a slow load, and do not repaint-drop their caret either.
    if (host.articleNoteBody !== host.articleNoteSavedBody || host.articleNoteConflict !== null) return;
    // A slow initial GET can resolve after a successful save; its payload
    // is older than the version just saved, so applying it would unsave.
    if (note.updatedAt < host.articleNoteUpdatedAt) return;
    host.articleNoteBody = note.body;
    host.articleNoteSavedBody = note.body;
    host.articleNoteUpdatedAt = note.updatedAt;
    host.articleNoteConflict = null;
    host.paint();
}

export function useServerNote(host: ArticleNoteActionHost): void {
    host.articleNoteBody = host.articleNoteConflict ?? '';
    host.articleNoteSavedBody = host.articleNoteBody;
    host.articleNoteUpdatedAt = host.articleNoteConflictUpdatedAt;
    host.articleNoteConflict = null;
    host.articleNoteStatus = '';
    host.paint();
}

export async function saveArticleNoteNow(host: ArticleNoteActionHost, baseUpdatedAt: number): Promise<void> {
    const current = host.article;
    if (!current) return;
    const body = host.articleNoteBody;
    if (body === host.articleNoteSavedBody && host.articleNoteConflict === null) return;
    const id = current.id;
    host.articleNoteStatus = 'Saving…';
    host.paint();
    try {
        const saved = await saveArticleNote(id, body, baseUpdatedAt);
        if (!host.isConnected || host.article?.id !== id) return;
        host.articleNoteBody = saved.body;
        host.articleNoteSavedBody = saved.body;
        host.articleNoteUpdatedAt = saved.updatedAt;
        host.articleNoteConflict = null;
        host.articleNoteStatus = saved.body ? 'Saved' : '';
    } catch (err) {
        if (!host.isConnected || host.article?.id !== id) return;
        if (err instanceof NoteConflictError) {
            host.articleNoteConflict = err.server.body;
            host.articleNoteConflictUpdatedAt = err.server.updatedAt;
            host.articleNoteStatus = '';
        } else {
            host.articleNoteStatus = 'Could not save your note — check your connection and try again.';
        }
    }
    host.paint();
}
