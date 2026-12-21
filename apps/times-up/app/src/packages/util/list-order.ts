/**
 * Map an index into a reordered list by the item id it pointed at. Hot
 * re-ranking moves rows under index-based state (cursor, selection anchor,
 * auto-mark boundary); remapping by id keeps that state on the same article.
 * A negative index (nothing selected) stays negative.
 */
export function remapIndexById<T extends { id: string }>(
    previous: readonly T[],
    next: readonly T[],
    index: number,
): number {
    if (index < 0) return index;
    const id = previous[index]?.id;
    if (id === undefined) return index;
    const found = next.findIndex((item) => item.id === id);
    if (found !== -1) return found;
    return Math.max(0, Math.min(index, next.length - 1));
}
