// Sidebar views order: the shipped default, validation, and within-group drag moves.
import {
    DEFAULT_VIEWS_ORDER,
    TOP_VIEW_KEYS,
    loadViewsOrder,
    moveViewKey,
    restViewKeys,
    saveViewsOrder,
    topViewKeys,
    viewGroup,
} from '../../src/services/views-order';
import { lineSide, reorderInterestingIds } from '../../src/web-components/source-list/interaction/source-list-drag';
import { assert } from '../smoke-assert';

const BELOW_ROW_Y = 200;
const AFTER_MIDPOINT_Y = 120;
const ABOVE_MIDPOINT_Y = 119;
const TOP_EDGE_Y = 100;

const mem = new Map<string, string>();
const gStorage = globalThis as Record<string, unknown>;
gStorage['localStorage'] = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
};

// ---- defaults ----
assert(loadViewsOrder().join(',') === DEFAULT_VIEWS_ORDER.join(','), 'empty storage loads the shipped order');
assert(TOP_VIEW_KEYS.join(',') === 'all,today', 'All and Today pin above Interesting');
assert(viewGroup('all') === 'top' && viewGroup('today') === 'top', 'All and Today group top');
assert(viewGroup('alerts') === 'rest', 'Alerts groups with the rest');
assert(DEFAULT_VIEWS_ORDER.at(-1) === 'interesting', 'Interesting ships last in the default order');
assert(viewGroup('interesting') === 'rest', 'Interesting groups with the rest');
assert(topViewKeys(DEFAULT_VIEWS_ORDER).join(',') === 'all,today', 'top split keeps stored order');
assert(restViewKeys(DEFAULT_VIEWS_ORDER)[0] === 'alerts', 'rest split drops the pins');

// ---- persistence round trip ----
saveViewsOrder(['today', 'all', ...restViewKeys(DEFAULT_VIEWS_ORDER)]);
assert(loadViewsOrder()[0] === 'today', 'a Today-first order round trips');
saveViewsOrder([...DEFAULT_VIEWS_ORDER]);

// ---- validation ----
mem.set('times-up:views-order', JSON.stringify(['coverage', 'coverage', 'nope', 'today']));
assert(
    loadViewsOrder().join(',') ===
        'coverage,today,all,alerts,frontpage,brief,focus,saved,listen,backgrounder,boards,explore,entities,ask,interesting',
    'stored order keeps known keys first, drops dupes and unknowns, appends the missing in shipped order',
);
mem.set('times-up:views-order', 'not json');
assert(loadViewsOrder().join(',') === DEFAULT_VIEWS_ORDER.join(','), 'garbage storage falls back to shipped order');
saveViewsOrder([...DEFAULT_VIEWS_ORDER]);

// ---- within-group moves ----
const order = [...DEFAULT_VIEWS_ORDER];
assert(
    moveViewKey(order, 'today', 'all').slice(0, 2).join(',') === 'today,all',
    'Today drags above All within the top group',
);
assert(
    moveViewKey(order, 'alerts', null).at(-1) === 'alerts',
    'dropping on empty space lands at the end of its own group',
);
assert(
    moveViewKey(order, 'all', 'alerts').slice(0, 2).join(',') === 'today,all',
    'a cross-group target lands at the end of the dragged group instead of crossing',
);
assert(
    moveViewKey(order, 'interesting', 'all', 'before')[0] === 'interesting',
    'Interesting drags above All like any view',
);
assert(
    moveViewKey(order, 'all', 'interesting', 'after').indexOf('all') >
        moveViewKey(order, 'all', 'interesting', 'after').indexOf('interesting'),
    'All drags below Interesting like any view',
);
assert(moveViewKey(order, 'coverage', 'alerts')[2] === 'coverage', 'Coverage drags above Alerts within the rest group');
assert(moveViewKey(order, 'all', 'all').join(',') === order.join(','), 'dropping on itself is a no-op');
assert(
    moveViewKey(order, 'nope', 'all').join(',') === order.join(','),
    'an unknown dragged key leaves the order alone',
);

// ---- the drop lands where the insertion line previewed ----
assert(moveViewKey(order, 'alerts', 'frontpage', 'after')[3] === 'alerts', 'after drops below the target row');
assert(moveViewKey(order, 'coverage', 'alerts', 'before')[2] === 'coverage', 'before drops above the target row');
assert(
    moveViewKey(order, 'today', 'all', 'after').slice(0, 2).join(',') === 'all,today',
    'after on the earlier row swaps the pair',
);
assert(
    reorderInterestingIds(['a', 'b', 'c'], 'a', 'c', 'after').join(',') === 'b,c,a',
    'an after drop lands below the target interesting row',
);
assert(
    reorderInterestingIds(['a', 'b', 'c'], 'c', 'a', 'before').join(',') === 'c,a,b',
    'a before drop lands above the target interesting row',
);

// ---- the pointer-half test the line and the drop share ----
const row = { getBoundingClientRect: () => ({ top: 100, height: 40 }) } as unknown as HTMLElement;
assert(lineSide(row, TOP_EDGE_Y) === 'before', 'the top edge reads before');
assert(lineSide(row, ABOVE_MIDPOINT_Y) === 'before', 'above the midpoint reads before');
assert(lineSide(row, AFTER_MIDPOINT_Y) === 'after', 'the midpoint reads after');
assert(lineSide(row, BELOW_ROW_Y) === 'after', 'below the row reads after');
const flat = { getBoundingClientRect: () => ({ top: 0, height: 0 }) } as unknown as HTMLElement;
assert(lineSide(flat, 0) === null, 'a row with no box reads neither side');
