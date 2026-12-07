// Sidebar splitter smoke: the keyboard path is the only way to set the width
// without a pointer, so the stepping and clamping are pinned here. The component
// itself needs a DOM to instantiate, so the arithmetic lives in
// source-list-settings and is tested through it.
import {
    MAX_SIDEBAR_WIDTH,
    MIN_SIDEBAR_WIDTH,
    SIDEBAR_KEY_STEP,
    SIDEBAR_KEY_STEP_LARGE,
    clampSidebarWidth,
    nextSidebarWidth,
} from '../../src/web-components/source-list/render/source-list-settings';
import { assert } from '../smoke-assert';
import { interestingBadgeCap } from '../../src/web-components/source-list/feeds/source-list-feeds';
import type { Feed } from '../../src/packages/core/types';

const SUBPIXEL_OFFSET = 0.4;
const OVERSIZED_SIDEBAR_WIDTH = 99999;
const EXPECTED_F2_UNREAD = 53;
const SHARED_WITH_IGNORED_FOLDER_UNREAD = 50;
const EXPECTED_F1_UNREAD = 83;
const FEED_C_UNREAD = 20;
const FEED_B_UNREAD = 33;
const FEED_A_UNREAD = 50;

// ---- Interesting is a subset of All ----
{
    const feed = (id: string, unread: number, folderIds: string[]): Feed => ({
        id,
        title: id,
        url: `https://example.test/${id}`,
        folderIds,
        unread,
        addedAt: 1,
    });
    const feeds = [
        feed('a', FEED_A_UNREAD, ['f1']),
        feed('b', FEED_B_UNREAD, ['f1', 'f2']),
        feed('c', FEED_C_UNREAD, ['f2']),
    ];
    assert(interestingBadgeCap(feeds, 'f1', {}) === EXPECTED_F1_UNREAD, 'a folder cap is the unread sum of its feeds');
    assert(interestingBadgeCap(feeds, 'f1', { f1: true }) === 0, 'an ignored folder cannot feed the badge');
    assert(
        interestingBadgeCap(feeds, 'f1', { f2: true }) === SHARED_WITH_IGNORED_FOLDER_UNREAD,
        'a feed shared with an ignored folder is excluded',
    );
    assert(interestingBadgeCap(feeds, 'f2', {}) === EXPECTED_F2_UNREAD, 'the other folder keeps its own unread');
}

const mid = Math.round((MIN_SIDEBAR_WIDTH + MAX_SIDEBAR_WIDTH) / 2);

// ---- arrows step, Shift steps coarse ----
assert(nextSidebarWidth(mid, 'ArrowRight', false) === mid + SIDEBAR_KEY_STEP, 'ArrowRight steps');
assert(nextSidebarWidth(mid, 'ArrowLeft', false) === mid - SIDEBAR_KEY_STEP, 'ArrowLeft steps');
assert(nextSidebarWidth(mid, 'ArrowRight', true) === mid + SIDEBAR_KEY_STEP_LARGE, 'Shift ArrowRight steps coarse');
assert(nextSidebarWidth(mid, 'ArrowLeft', true) === mid - SIDEBAR_KEY_STEP_LARGE, 'Shift ArrowLeft steps coarse');
assert(SIDEBAR_KEY_STEP_LARGE > SIDEBAR_KEY_STEP, 'the coarse step is larger');

// ---- Home and End jump to the bounds ----
assert(nextSidebarWidth(mid, 'Home', false) === MIN_SIDEBAR_WIDTH, 'Home goes to min');
assert(nextSidebarWidth(mid, 'End', false) === MAX_SIDEBAR_WIDTH, 'End goes to max');
assert(nextSidebarWidth(MAX_SIDEBAR_WIDTH, 'Home', true) === MIN_SIDEBAR_WIDTH, 'Home ignores Shift');

// ---- clamping holds at both ends, so a key repeat cannot drift past ----
assert(nextSidebarWidth(MAX_SIDEBAR_WIDTH, 'ArrowRight', false) === MAX_SIDEBAR_WIDTH, 'ArrowRight clamps at max');
assert(
    nextSidebarWidth(MAX_SIDEBAR_WIDTH, 'ArrowRight', true) === MAX_SIDEBAR_WIDTH,
    'coarse ArrowRight clamps at max',
);
assert(nextSidebarWidth(MIN_SIDEBAR_WIDTH, 'ArrowLeft', false) === MIN_SIDEBAR_WIDTH, 'ArrowLeft clamps at min');
assert(nextSidebarWidth(MIN_SIDEBAR_WIDTH, 'ArrowLeft', true) === MIN_SIDEBAR_WIDTH, 'coarse ArrowLeft clamps at min');

// ---- a key that is not ours must be left alone, so it is not preventDefaulted ----
for (const key of ['Enter', ' ', 'Escape', 'a', 'PageDown', 'Tab', 'ArrowUp', 'ArrowDown']) {
    assert(nextSidebarWidth(mid, key, false) === null, `ignores ${key}`);
    assert(nextSidebarWidth(mid, key, true) === null, `ignores ${key} with Shift`);
}

// ---- the drag path shares the same clamp, so the two cannot disagree ----
assert(clampSidebarWidth(0) === MIN_SIDEBAR_WIDTH, 'clamp below min');
assert(clampSidebarWidth(OVERSIZED_SIDEBAR_WIDTH) === MAX_SIDEBAR_WIDTH, 'clamp above max');
assert(clampSidebarWidth(mid) === mid, 'clamp passes a mid value through');
assert(clampSidebarWidth(mid + SUBPIXEL_OFFSET) === mid, 'clamp rounds to a whole pixel');
assert(
    nextSidebarWidth(mid, 'ArrowRight', false) === clampSidebarWidth(mid + SIDEBAR_KEY_STEP),
    'the key path and the drag clamp agree',
);
