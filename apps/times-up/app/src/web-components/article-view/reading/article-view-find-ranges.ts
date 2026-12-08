/** Collect non-overlapping, case-insensitive matches without mutating article markup. */
export function findRanges(content: ParentNode, query: string): Range[] {
    const needle = query.toLowerCase();
    if (!needle) return [];
    const ranges: Range[] = [];
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
        const text = node.textContent ?? '';
        const lower = text.toLowerCase();
        let from = 0;
        let at = lower.indexOf(needle, from);
        while (at >= 0) {
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + needle.length);
            ranges.push(range);
            from = at + needle.length;
            at = lower.indexOf(needle, from);
        }
        node = walker.nextNode();
    }
    return ranges;
}

export function stepFindIndex(index: number, count: number, delta: number): number {
    if (count <= 0) return 0;
    return (index + delta + count) % count;
}
