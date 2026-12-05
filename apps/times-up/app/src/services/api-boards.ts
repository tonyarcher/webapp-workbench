import type { Board, BoardEntry, BoardEvidencePin, SharedBoard } from '../types';
import { API_VERSION, API_VERSION_HEADER, apiFetch, apiUrl, authedFetch, errorMessage } from './api-client';

export async function fetchBoards(): Promise<Board[]> {
    const data = await apiFetch('/boards');
    return (data as { items: Board[] }).items;
}
export async function createBoard(title: string): Promise<Board> {
    return apiFetch('/boards', { method: 'POST', body: JSON.stringify({ title }) }) as Promise<Board>;
}
export async function renameBoard(id: string, title: string): Promise<Board> {
    return apiFetch(`/boards/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify({ title }),
    }) as Promise<Board>;
}
export async function deleteBoard(id: string): Promise<{ ok: true }> {
    return apiFetch(`/boards/${encodeURIComponent(id)}`, { method: 'DELETE' }) as Promise<{ ok: true }>;
}
export async function reorderBoards(ids: string[]): Promise<{ ok: true }> {
    return apiFetch('/boards/reorder', { method: 'POST', body: JSON.stringify({ ids }) }) as Promise<{ ok: true }>;
}
export async function fetchBoardEntries(boardId: string): Promise<BoardEntry[]> {
    const data = await apiFetch(`/boards/${encodeURIComponent(boardId)}/entries`);
    return (data as { items: BoardEntry[] }).items;
}
export async function addToBoard(boardId: string, articleId: string): Promise<BoardEntry> {
    return apiFetch(`/boards/${encodeURIComponent(boardId)}/entries`, {
        method: 'POST',
        body: JSON.stringify({ articleId }),
    }) as Promise<BoardEntry>;
}
export async function fetchBoardEntryContent(boardId: string, articleId: string): Promise<string | null> {
    const data = (await apiFetch(
        `/boards/${encodeURIComponent(boardId)}/entries/${encodeURIComponent(articleId)}/content`,
    )) as { content?: string | null };
    return data.content ?? null;
}

export async function removeFromBoard(boardId: string, articleId: string): Promise<{ ok: true }> {
    return apiFetch(`/boards/${encodeURIComponent(boardId)}/entries/${encodeURIComponent(articleId)}`, {
        method: 'DELETE',
    }) as Promise<{ ok: true }>;
}
export async function setBoardNote(boardId: string, articleId: string, note: string): Promise<BoardEntry> {
    return apiFetch(`/boards/${encodeURIComponent(boardId)}/entries/${encodeURIComponent(articleId)}`, {
        method: 'PUT',
        body: JSON.stringify({ note }),
    }) as Promise<BoardEntry>;
}
export async function reorderBoardEntries(boardId: string, articleIds: string[]): Promise<{ ok: true }> {
    return apiFetch(`/boards/${encodeURIComponent(boardId)}/entries/reorder`, {
        method: 'POST',
        body: JSON.stringify({ articleIds }),
    }) as Promise<{ ok: true }>;
}
export async function searchBoard(boardId: string, q: string): Promise<BoardEntry[]> {
    const data = await apiFetch(`/boards/${encodeURIComponent(boardId)}/search?q=${encodeURIComponent(q)}`);
    return (data as { items: BoardEntry[] }).items;
}
export async function shareBoard(boardId: string): Promise<{ token: string }> {
    return apiFetch(`/boards/${encodeURIComponent(boardId)}/share`, { method: 'POST' }) as Promise<{ token: string }>;
}
export async function revokeBoardShare(boardId: string): Promise<Board> {
    return apiFetch(`/boards/${encodeURIComponent(boardId)}/share`, { method: 'DELETE' }) as Promise<Board>;
}
/** Public board fetch: no auth token, so any signed-in account can open a shared link. */
export async function fetchSharedBoard(token: string): Promise<SharedBoard> {
    const res = await fetch(apiUrl(`/boards/shared/${encodeURIComponent(token)}`), {
        headers: { [API_VERSION_HEADER]: API_VERSION },
    });
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as SharedBoard;
}
export async function exportBoardOpml(boardId: string): Promise<string> {
    const res = await authedFetch(`/boards/${encodeURIComponent(boardId)}/opml`);
    if (!res.ok) throw new Error(await errorMessage(res));
    return res.text();
}
export async function fetchBoardEvidence(boardId: string): Promise<BoardEvidencePin[]> {
    const data = await apiFetch(`/boards/${encodeURIComponent(boardId)}/evidence`);
    return (data as { items: BoardEvidencePin[] }).items;
}
export async function pinBoardEvidence(
    boardId: string,
    articleId: string,
    evidenceId: string,
): Promise<BoardEvidencePin> {
    return apiFetch(`/boards/${encodeURIComponent(boardId)}/evidence`, {
        method: 'POST',
        body: JSON.stringify({ articleId, evidenceId }),
    }) as Promise<BoardEvidencePin>;
}
export async function removeBoardEvidencePin(boardId: string, pinId: string): Promise<{ ok: true }> {
    return apiFetch(`/boards/${encodeURIComponent(boardId)}/evidence/${encodeURIComponent(pinId)}`, {
        method: 'DELETE',
    }) as Promise<{ ok: true }>;
}
export async function setBoardEvidenceNote(boardId: string, pinId: string, note: string): Promise<BoardEvidencePin> {
    return apiFetch(`/boards/${encodeURIComponent(boardId)}/evidence/${encodeURIComponent(pinId)}`, {
        method: 'PUT',
        body: JSON.stringify({ note }),
    }) as Promise<BoardEvidencePin>;
}
export async function reorderBoardEvidencePins(boardId: string, pinIds: string[]): Promise<{ ok: true }> {
    return apiFetch(`/boards/${encodeURIComponent(boardId)}/evidence/reorder`, {
        method: 'POST',
        body: JSON.stringify({ pinIds }),
    }) as Promise<{ ok: true }>;
}
