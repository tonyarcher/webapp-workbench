import type { Feed, Folder, SavedSearch } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

/** Library reads, folders and saved searches: the sidebar's own data. */
export class LibraryApi extends ApiDomain {
    folders(): Promise<{ folders: Folder[]; savedSearches?: SavedSearch[] }> {
        return this.get('/library/folders');
    }

    feeds(): Promise<{ feeds: Feed[] }> {
        return this.get('/library/feeds');
    }

    counts(): Promise<{ counts: Record<string, number>; savedSearchCounts?: Record<string, number> }> {
        return this.get('/library/counts');
    }

    addFolder(title: string): Promise<Folder> {
        return this.post('/folders', { title });
    }

    renameFolder(id: string, title: string): Promise<Folder> {
        return this.put(`/folders/${id}`, { title });
    }

    deleteFolder(id: string): Promise<{ ok: true }> {
        return this.del(`/folders/${id}`);
    }

    reorderFolders(ids: string[]): Promise<{ ok: true }> {
        return this.post('/folders/reorder', { ids });
    }

    addSavedSearch(body: {
        title: string;
        query: string;
        scopeKind: string;
        scopeId?: string | undefined;
    }): Promise<SavedSearch> {
        return this.post('/saved-searches', body);
    }

    updateSavedSearch(
        id: string,
        body: {
            title?: string;
            query?: string;
            scopeKind?: string;
            scopeId?: string | null;
            alert?: boolean;
            alertPush?: boolean;
        },
    ): Promise<SavedSearch> {
        return this.put(`/saved-searches/${id}`, body);
    }

    deleteSavedSearch(id: string): Promise<{ ok: true }> {
        return this.del(`/saved-searches/${id}`);
    }

    reorderSavedSearches(ids: string[]): Promise<{ ok: true }> {
        return this.post('/saved-searches/reorder', { ids });
    }
}

export const libraryApi = new LibraryApi();
