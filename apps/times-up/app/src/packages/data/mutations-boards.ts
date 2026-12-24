import { invalidateBoard, invalidateBoards } from './query';
import { toastApiError, toastInfo } from '../../services/platform/toast';
import { enqueueOutbox } from '../../services/syncing/outbox';
import { boardsApi } from '../../services/api';
import { pruneSettingsForRemoved } from '../../services/syncing/settings/settings-prune-sync';

export async function createBoard(title: string): Promise<import('../core/types').Board | null> {
    try {
        const board = await boardsApi.create(title);
        await invalidateBoards();
        return board;
    } catch (err) {
        toastApiError(err, 'Could not create board.');
        return null;
    }
}

export async function renameBoard(id: string, title: string): Promise<boolean> {
    try {
        await boardsApi.rename(id, title);
        await invalidateBoards();
        return true;
    } catch (err) {
        toastApiError(err, 'Could not rename board.');
        return false;
    }
}

export async function removeBoard(id: string): Promise<boolean> {
    try {
        await boardsApi.delete(id);
        pruneSettingsForRemoved({ boardIds: [id] });
        await invalidateBoards();
        await invalidateBoard(id);
        return true;
    } catch (err) {
        toastApiError(err, 'Could not delete board.');
        return false;
    }
}

export async function reorderBoards(ids: string[]): Promise<boolean> {
    try {
        await boardsApi.reorder(ids);
        await invalidateBoards();
        return true;
    } catch (err) {
        toastApiError(err, 'Could not reorder boards.');
        return false;
    }
}

export async function addToBoard(boardId: string, articleId: string): Promise<boolean> {
    try {
        await boardsApi.addEntry(boardId, articleId);
        await invalidateBoard(boardId);
        window.dispatchEvent(new CustomEvent('boards-changed'));
        return true;
    } catch (err) {
        toastApiError(err, 'Could not add to board.');
        return false;
    }
}

export async function removeFromBoard(boardId: string, articleId: string): Promise<boolean> {
    try {
        await boardsApi.removeEntry(boardId, articleId);
        await invalidateBoard(boardId);
        window.dispatchEvent(new CustomEvent('boards-changed'));
        return true;
    } catch (err) {
        toastApiError(err, 'Could not remove from board.');
        return false;
    }
}

export async function saveBoardNote(boardId: string, articleId: string, note: string): Promise<boolean> {
    try {
        await boardsApi.setEntryNote(boardId, articleId, note);
        await invalidateBoard(boardId);
        return true;
    } catch (err) {
        try {
            await enqueueOutbox({ kind: 'board-note', boardId, articleId, note });
            toastInfo('Offline — note queued; will sync on reconnect.');
            return true;
        } catch {
            toastApiError(err, 'Could not save note.');
            return false;
        }
    }
}

export async function reorderBoardEntries(boardId: string, articleIds: string[]): Promise<boolean> {
    try {
        await boardsApi.reorderEntries(boardId, articleIds);
        await invalidateBoard(boardId);
        return true;
    } catch (err) {
        toastApiError(err, 'Could not reorder board entries.');
        return false;
    }
}

export async function pinBoardEvidence(boardId: string, articleId: string, evidenceId: string): Promise<boolean> {
    try {
        await boardsApi.pinEvidence(boardId, articleId, evidenceId);
        await invalidateBoard(boardId);
        window.dispatchEvent(new CustomEvent('boards-changed'));
        return true;
    } catch (err) {
        toastApiError(err, 'Could not pin evidence.');
        return false;
    }
}

export async function removeBoardEvidencePin(boardId: string, pinId: string): Promise<boolean> {
    try {
        await boardsApi.removeEvidence(boardId, pinId);
        await invalidateBoard(boardId);
        window.dispatchEvent(new CustomEvent('boards-changed'));
        return true;
    } catch (err) {
        toastApiError(err, 'Could not remove pinned evidence.');
        return false;
    }
}

export async function saveBoardEvidenceNote(boardId: string, pinId: string, note: string): Promise<boolean> {
    try {
        await boardsApi.setEvidenceNote(boardId, pinId, note);
        await invalidateBoard(boardId);
        return true;
    } catch (err) {
        toastApiError(err, 'Could not save evidence note.');
        return false;
    }
}

export async function reorderBoardEvidencePins(boardId: string, pinIds: string[]): Promise<boolean> {
    try {
        await boardsApi.reorderEvidence(boardId, pinIds);
        await invalidateBoard(boardId);
        return true;
    } catch (err) {
        toastApiError(err, 'Could not reorder evidence.');
        return false;
    }
}
