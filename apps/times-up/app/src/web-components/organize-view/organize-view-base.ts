import { movedFolderOrder } from './organize-folder-order';

/** Shared defaults for the Organize view component. */
export abstract class OrganizeViewBase extends HTMLElement {
    protected movedFolderOrder(ids: readonly string[], index: number, delta: -1 | 1): string[] {
        return movedFolderOrder(ids, index, delta);
    }
}
