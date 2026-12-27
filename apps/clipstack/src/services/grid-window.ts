export interface GridWindow {
    /** First visible item index (inclusive). */
    start: number;
    /** Last visible item index (exclusive). */
    end: number;
    /** Spacer height above the window, in pixels. */
    padTop: number;
    /** Spacer height below the window, in pixels. */
    padBottom: number;
}

export interface GridWindowParams {
    total: number;
    columns: number;
    rowHeight: number;
    scrollTop: number;
    viewportHeight: number;
    overscanRows?: number;
}

const DEFAULT_OVERSCAN_ROWS = 1;

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

/**
 * Computes the item index range to render for a fixed-size grid.
 * Only items in/near the viewport are returned so offscreen thumbnails never load.
 */
export function computeGridWindow(params: GridWindowParams): GridWindow {
    const total = Math.max(0, Math.floor(params.total));
    const columns = Math.floor(params.columns);
    const rowHeight = params.rowHeight;
    const viewportHeight = params.viewportHeight;
    const scrollTop = Math.max(0, params.scrollTop);
    const overscanRows = Math.max(0, Math.floor(params.overscanRows ?? DEFAULT_OVERSCAN_ROWS));

    if (total === 0) {
        return { start: 0, end: 0, padTop: 0, padBottom: 0 };
    }
    if (columns <= 0 || rowHeight <= 0 || viewportHeight <= 0) {
        return { start: 0, end: total, padTop: 0, padBottom: 0 };
    }

    const rows = Math.ceil(total / columns);
    const firstVisibleRow = Math.floor(scrollTop / rowHeight);
    const lastVisibleRow = Math.ceil((scrollTop + viewportHeight) / rowHeight) - 1;

    const rowStart = clamp(firstVisibleRow - overscanRows, 0, rows - 1);
    const rowEnd = clamp(lastVisibleRow + overscanRows, 0, rows - 1);

    const start = rowStart * columns;
    const end = Math.min(total, (rowEnd + 1) * columns);
    const padTop = rowStart * rowHeight;
    const padBottom = Math.max(0, (rows - (rowEnd + 1)) * rowHeight);

    return { start, end, padTop, padBottom };
}
