/**
 * The gateway app catalog as the apps launcher reads it: the JSON rendered
 * from apps.json at /apps.json (see GatewaySupport.kt in buildSrc). Pure
 * parsing and filtering, no DOM, so it is smoke-testable in Node.
 */

export interface GatewayAppEntry {
    /** Catalog slug, e.g. times-up. Stored in the profile meta pinned list. */
    id: string;
    /** Display name from apps.json. */
    label: string;
    /** Gateway subpath, leading and trailing slash, e.g. /times-up/. */
    path: string;
}

const APP_ID_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Validate an unknown catalog body. Malformed entries are dropped, never
 * thrown: a bad render must not take every app header down with it.
 */
export function parseGatewayCatalog(value: unknown): GatewayAppEntry[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const entries: GatewayAppEntry[] = [];
    for (const raw of value) {
        if (typeof raw !== 'object' || raw === null) continue;
        const record = raw as Record<string, unknown>;
        const id = record['id'];
        const label = record['label'];
        const path = record['path'];
        if (typeof id !== 'string' || !APP_ID_SLUG.test(id) || seen.has(id)) continue;
        if (typeof label !== 'string' || label.trim() === '') continue;
        if (typeof path !== 'string' || !path.startsWith('/') || !path.endsWith('/')) continue;
        seen.add(id);
        entries.push({ id, label, path });
    }
    return entries;
}

/** Case-insensitive substring match over label, id, and path. */
export function matchesFilter(entry: GatewayAppEntry, filter: string): boolean {
    const needle = filter.trim().toLowerCase();
    if (needle === '') return true;
    const haystack = (entry.label + ' ' + entry.id + ' ' + entry.path).toLowerCase();
    return haystack.includes(needle);
}

export function filterApps(entries: readonly GatewayAppEntry[], filter: string): GatewayAppEntry[] {
    return entries.filter((entry) => matchesFilter(entry, filter));
}

/**
 * Split entries into the pinned section (in the order the user pinned them)
 * and everything else (in catalog order).
 */
export function partitionApps(
    entries: readonly GatewayAppEntry[],
    pinnedIds: readonly string[],
): { pinned: GatewayAppEntry[]; rest: GatewayAppEntry[] } {
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const pinned: GatewayAppEntry[] = [];
    const pinnedSeen = new Set<string>();
    for (const id of pinnedIds) {
        const entry = byId.get(id);
        if (entry !== undefined && !pinnedSeen.has(id)) {
            pinnedSeen.add(id);
            pinned.push(entry);
        }
    }
    const rest = entries.filter((entry) => !pinnedSeen.has(entry.id));
    return { pinned, rest };
}

/** The catalog id whose path prefixes the current pathname, longest match wins. */
export function currentAppId(entries: readonly GatewayAppEntry[], pathname: string): string | null {
    let best: GatewayAppEntry | null = null;
    for (const entry of entries) {
        if (pathname.startsWith(entry.path) && (best === null || entry.path.length > best.path.length)) {
            best = entry;
        }
    }
    return best?.id ?? null;
}

/**
 * Candidate icon URLs for an app path, relative to the gateway base. Apps
 * ship either favicon.svg or icon.svg at their public root; try both so the
 * launcher can show a real icon instead of a letter placeholder.
 */
export function appIconPaths(path: string): string[] {
    return [path + 'favicon.svg', path + 'icon.svg'];
}
