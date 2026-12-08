import { addToBoard, createBoard as createBoardMutation, removeFromBoard } from '../../../../packages/data/mutations';
import { isSnapshotArticle } from '../../../../services/syncing/saved-queue';
import type { Board } from '../../../../packages/core/types';
import { boardsApi } from '../../../../services/api';
import type { ArticleViewActionsHost } from './article-view-actions-host';

export async function openBoardPicker(host: ArticleViewActionsHost): Promise<void> {
    const a = host.article;
    if (!a || isSnapshotArticle(a)) return;
    host.boardPickerOpen = true;
    host.newBoardTitle = '';
    host.paint();
    try {
        const boards = await boardsApi.list();
        host.boards = boards;
        const membership = new Set<string>();
        await Promise.all(
            boards.map(async (b) => {
                try {
                    const entries = await boardsApi.entries(b.id);
                    if (entries.some((e) => e.articleId === a.id)) membership.add(b.id);
                } catch {
                    /* ignore */
                }
            }),
        );
        host.boardMembership = membership;
        host.paint();
    } catch {
        host.boards = [];
        host.paint();
    }
}

export async function toggleBoardMembership(
    host: ArticleViewActionsHost,
    board: Board,
    articleId: string,
): Promise<void> {
    if (host.boardMembership.has(board.id)) {
        if (await removeFromBoard(board.id, articleId)) {
            const next = new Set(host.boardMembership);
            next.delete(board.id);
            host.boardMembership = next;
            host.paint();
        }
    } else {
        if (await addToBoard(board.id, articleId)) {
            const next = new Set(host.boardMembership);
            next.add(board.id);
            host.boardMembership = next;
            host.paint();
        }
    }
}

export async function createBoardFromPicker(host: ArticleViewActionsHost): Promise<void> {
    const title = host.newBoardTitle.trim();
    if (!title || !host.article) return;
    const board = await createBoardMutation(title);
    if (!board) return;
    host.newBoardTitle = '';
    host.boards = [...host.boards, board];
    await addToBoard(board.id, host.article.id);
    const next = new Set(host.boardMembership);
    next.add(board.id);
    host.boardMembership = next;
    host.paint();
}
