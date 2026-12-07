import type { Board, BoardEntry, BoardEvidencePin, SharedBoard } from '../../../packages/core/types';
import { API_VERSION, API_VERSION_HEADER, apiUrl, authedFetch, errorMessage } from '../api-client';
import { ApiDomain } from '../api-domain';

/** Boards, their entries, pinned evidence and public sharing. */
export class BoardsApi extends ApiDomain {
    async list(): Promise<Board[]> {
        const data = await this.get<{ items: Board[] }>('/boards');
        return data.items;
    }

    create(title: string): Promise<Board> {
        return this.post('/boards', { title });
    }

    rename(id: string, title: string): Promise<Board> {
        return this.put(`/boards/${encodeURIComponent(id)}`, { title });
    }

    delete(id: string): Promise<{ ok: true }> {
        return this.del(`/boards/${encodeURIComponent(id)}`);
    }

    reorder(ids: string[]): Promise<{ ok: true }> {
        return this.post('/boards/reorder', { ids });
    }

    async entries(boardId: string): Promise<BoardEntry[]> {
        const data = await this.get<{ items: BoardEntry[] }>(`/boards/${encodeURIComponent(boardId)}/entries`);
        return data.items;
    }

    addEntry(boardId: string, articleId: string): Promise<BoardEntry> {
        return this.post(`/boards/${encodeURIComponent(boardId)}/entries`, { articleId });
    }

    async entryContent(boardId: string, articleId: string): Promise<string | null> {
        const data = await this.get<{ content?: string | null }>(
            `/boards/${encodeURIComponent(boardId)}/entries/${encodeURIComponent(articleId)}/content`,
        );
        return data.content ?? null;
    }

    removeEntry(boardId: string, articleId: string): Promise<{ ok: true }> {
        return this.del(`/boards/${encodeURIComponent(boardId)}/entries/${encodeURIComponent(articleId)}`);
    }

    setEntryNote(boardId: string, articleId: string, note: string): Promise<BoardEntry> {
        return this.put(`/boards/${encodeURIComponent(boardId)}/entries/${encodeURIComponent(articleId)}`, { note });
    }

    reorderEntries(boardId: string, articleIds: string[]): Promise<{ ok: true }> {
        return this.post(`/boards/${encodeURIComponent(boardId)}/entries/reorder`, { articleIds });
    }

    async search(boardId: string, q: string): Promise<BoardEntry[]> {
        const data = await this.get<{ items: BoardEntry[] }>(
            `/boards/${encodeURIComponent(boardId)}/search?q=${encodeURIComponent(q)}`,
        );
        return data.items;
    }

    share(boardId: string): Promise<{ token: string }> {
        return this.post(`/boards/${encodeURIComponent(boardId)}/share`);
    }

    revokeShare(boardId: string): Promise<Board> {
        return this.del(`/boards/${encodeURIComponent(boardId)}/share`);
    }

    /** Public board fetch: no auth token, so any signed-in account can open a shared link. */
    async shared(token: string): Promise<SharedBoard> {
        const res = await fetch(apiUrl(`/boards/shared/${encodeURIComponent(token)}`), {
            headers: { [API_VERSION_HEADER]: API_VERSION },
        });
        if (!res.ok) throw new Error(await errorMessage(res));
        return (await res.json()) as SharedBoard;
    }

    async opml(boardId: string): Promise<string> {
        const res = await authedFetch(`/boards/${encodeURIComponent(boardId)}/opml`);
        if (!res.ok) throw new Error(await errorMessage(res));
        return res.text();
    }

    async evidence(boardId: string): Promise<BoardEvidencePin[]> {
        const data = await this.get<{ items: BoardEvidencePin[] }>(`/boards/${encodeURIComponent(boardId)}/evidence`);
        return data.items;
    }

    pinEvidence(boardId: string, articleId: string, evidenceId: string): Promise<BoardEvidencePin> {
        return this.post(`/boards/${encodeURIComponent(boardId)}/evidence`, { articleId, evidenceId });
    }

    removeEvidence(boardId: string, pinId: string): Promise<{ ok: true }> {
        return this.del(`/boards/${encodeURIComponent(boardId)}/evidence/${encodeURIComponent(pinId)}`);
    }

    setEvidenceNote(boardId: string, pinId: string, note: string): Promise<BoardEvidencePin> {
        return this.put(`/boards/${encodeURIComponent(boardId)}/evidence/${encodeURIComponent(pinId)}`, { note });
    }

    reorderEvidence(boardId: string, pinIds: string[]): Promise<{ ok: true }> {
        return this.post(`/boards/${encodeURIComponent(boardId)}/evidence/reorder`, { pinIds });
    }
}

export const boardsApi = new BoardsApi();
