import { currentAppId, filterApps, parseGatewayCatalog, parseAppsMeta, partitionApps } from '../src/index.ts';

const EXPECTED_VALID_ENTRIES = 3;

function assert(cond: boolean, msg: string): asserts cond {
    if (!cond) throw new Error('FAIL: ' + msg);
    console.log('ok: ' + msg);
}

const catalog = parseGatewayCatalog([
    { id: 'baseball', label: 'Baseball', path: '/baseball/' },
    { id: 'times-up', label: 'Times Up', path: '/times-up/' },
    { id: 'user-web', label: 'Accounts', path: '/auth/' },
    { id: 'Bad Id', label: 'Nope', path: '/nope/' },
    { id: 'baseball', label: 'Duplicate', path: '/dup/' },
    { id: 'fitness', label: 'Fitness', path: 'fitness' },
    'junk',
    null,
]);
assert(catalog.length === EXPECTED_VALID_ENTRIES, 'catalog keeps valid unique entries only');
assert(catalog[0]?.id === 'baseball', 'catalog order preserved');
assert(parseGatewayCatalog(null).length === 0, 'non-array catalog is empty');
assert(parseGatewayCatalog({}).length === 0, 'object catalog is empty');

assert(filterApps(catalog, '').length === EXPECTED_VALID_ENTRIES, 'empty filter keeps all');
assert(
    filterApps(catalog, 'BALL')
        .map((e) => e.id)
        .join(',') === 'baseball',
    'filter matches label',
);
assert(filterApps(catalog, 'times-up').length === 1, 'filter matches id');
assert(filterApps(catalog, '/auth/').length === 1, 'filter matches path');
assert(filterApps(catalog, 'zzzz').length === 0, 'filter with no match is empty');

const partitioned = partitionApps(catalog, ['times-up', 'ghost', 'baseball']);
assert(
    partitioned.pinned.map((e) => e.id).join(',') === 'times-up,baseball',
    'pinned section follows pin order, unknown ids dropped',
);
assert(partitioned.rest.map((e) => e.id).join(',') === 'user-web', 'rest keeps catalog order');

assert(currentAppId(catalog, '/baseball/') === 'baseball', 'current app exact path');
assert(currentAppId(catalog, '/times-up/article/1') === 'times-up', 'current app nested path');
assert(currentAppId(catalog, '/auth/') === 'user-web', 'current app is accounts');
assert(currentAppId(catalog, '/elsewhere/') === null, 'unknown path has no current app');

assert(parseAppsMeta(null).appsFilter === '', 'null meta defaults empty');
assert(parseAppsMeta({}).appsPinned.length === 0, 'missing meta fields default');
const meta = parseAppsMeta({
    meta: { appsFilter: 'ball', appsPinned: ['baseball', 'baseball', 'Bad Id', true] },
});
assert(meta.appsFilter === 'ball', 'meta filter parsed');
assert(meta.appsPinned.join(',') === 'baseball', 'meta pinned deduped and slug-checked');
assert(parseAppsMeta({ appsFilter: 42 }).appsFilter === '', 'non-string filter defaults empty');
console.log('umbrella smoke passed');
