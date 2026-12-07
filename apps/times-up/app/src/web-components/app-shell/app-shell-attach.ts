import type { View } from '../../packages/core/types';

interface BoardViewElement extends HTMLElement {
    boardId: string;
}
interface SharedBoardViewElement extends HTMLElement {
    shareToken: string;
}

export function attachBoardId(node: HTMLElement, route: View): void {
    const id = route.kind === 'board' ? route.id : '';
    node.setAttribute('board-id', id);
    (node as BoardViewElement).boardId = id;
}

export function attachSharedToken(node: HTMLElement, route: View): void {
    const token = route.kind === 'shared-board' ? route.token : '';
    node.setAttribute('token', token);
    (node as SharedBoardViewElement).shareToken = token;
}

export function attachClusterId(node: HTMLElement, route: View): void {
    node.setAttribute('cluster-id', route.kind === 'storyline' ? route.id : '');
}

export function attachEntityKey(node: HTMLElement, route: View): void {
    node.setAttribute('entity-key', route.kind === 'dossier' ? route.key : '');
}
