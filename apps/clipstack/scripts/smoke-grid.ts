function assert(cond: unknown, msg: string): void {
    if (!cond) throw new Error(`FAIL: ${msg}`);
}

export async function runGridSmoke(): Promise<void> {
    const GRID_COLUMNS = 3;
    const GRID_ROW_HEIGHT = 200;
    const GRID_VIEWPORT_HEIGHT = 600;
    const GRID_SMALL_TOTAL = 6;
    const GRID_MIDDLE_TOTAL = 100;
    const GRID_MIDDLE_SCROLL_TOP = 1000;
    const GRID_MIDDLE_VIEWPORT_HEIGHT = 400;
    const GRID_MIDDLE_OVERSCAN = 1;
    const GRID_MIDDLE_START = 12;
    const GRID_MIDDLE_END = 24;
    const GRID_MIDDLE_PAD_TOP_ROWS = 4;
    const GRID_MIDDLE_ROWS = 34;
    const GRID_MIDDLE_VISIBLE_END_ROW = 8;
    const GRID_CLAMP_TOTAL = 10;
    const GRID_CLAMP_SCROLL_TOP = 10000;
    const GRID_BAD_TOTAL = 5;
    const GRID_BAD_SCROLL_TOP = -10;
    const GRID_BAD_OVERSCAN = 2;

    // grid windowing: only visible rows render (no offscreen thumbnails)
    // (imported lazily below to keep test-first readable)
    {
        const { computeGridWindow } = await import('../src/services/grid-window');
        // empty
        {
            const w = computeGridWindow({
                total: 0,
                columns: GRID_COLUMNS,
                rowHeight: GRID_ROW_HEIGHT,
                scrollTop: 0,
                viewportHeight: GRID_VIEWPORT_HEIGHT,
            });
            assert(w.start === 0 && w.end === 0, 'grid window empty');
            assert(w.padTop === 0 && w.padBottom === 0, 'grid window empty pads');
        }
        // small list fits in viewport
        {
            const w = computeGridWindow({
                total: GRID_SMALL_TOTAL,
                columns: GRID_COLUMNS,
                rowHeight: GRID_ROW_HEIGHT,
                scrollTop: 0,
                viewportHeight: GRID_VIEWPORT_HEIGHT,
            });
            assert(w.start === 0 && w.end === GRID_SMALL_TOTAL, 'grid window small fits');
            assert(w.padTop === 0 && w.padBottom === 0, 'grid window small pads');
        }
        // scrolled into middle with overscan
        {
            const w = computeGridWindow({
                total: GRID_MIDDLE_TOTAL,
                columns: GRID_COLUMNS,
                rowHeight: GRID_ROW_HEIGHT,
                scrollTop: GRID_MIDDLE_SCROLL_TOP,
                viewportHeight: GRID_MIDDLE_VIEWPORT_HEIGHT,
                overscanRows: GRID_MIDDLE_OVERSCAN,
            });
            assert(w.start === GRID_MIDDLE_START, 'grid window middle start');
            assert(w.end === GRID_MIDDLE_END, 'grid window middle end');
            assert(w.padTop === GRID_MIDDLE_PAD_TOP_ROWS * GRID_ROW_HEIGHT, 'grid window middle padTop');
            assert(
                w.padBottom === (GRID_MIDDLE_ROWS - GRID_MIDDLE_VISIBLE_END_ROW) * GRID_ROW_HEIGHT,
                'grid window middle padBottom',
            );
        }
        // clamp to total
        {
            const w = computeGridWindow({
                total: GRID_CLAMP_TOTAL,
                columns: GRID_COLUMNS,
                rowHeight: GRID_ROW_HEIGHT,
                scrollTop: GRID_CLAMP_SCROLL_TOP,
                viewportHeight: GRID_MIDDLE_VIEWPORT_HEIGHT,
                overscanRows: GRID_MIDDLE_OVERSCAN,
            });
            assert(w.end === GRID_CLAMP_TOTAL, 'grid window clamps end to total');
            assert(w.start <= w.end, 'grid window start <= end');
        }
        // bad inputs degrade safely
        {
            const w = computeGridWindow({
                total: GRID_BAD_TOTAL,
                columns: 0,
                rowHeight: 0,
                scrollTop: GRID_BAD_SCROLL_TOP,
                viewportHeight: 0,
                overscanRows: GRID_BAD_OVERSCAN,
            });
            assert(w.start === 0 && w.end === GRID_BAD_TOTAL, 'grid window bad inputs show all');
        }
    }
}
