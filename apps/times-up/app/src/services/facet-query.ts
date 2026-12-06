/**
 * Facet selection -> search query composition (L3 explorer). One active
 * value per dimension: server operators AND repeated same-dimension terms,
 * so multi-select within a dimension would intersect to empty; single
 * select keeps the composed query predictable and savable as-is.
 */

const WEEK_START_DAYS_AGO = 6;
const MONTH_START_DAYS_AGO = 29;
const MONTH_MIDPOINT_DAYS_AGO = 7;
const OLDER_THAN_DAYS_AGO = 30;
export interface FacetChoice {
    value: string;
    label: string;
}

export interface FacetSelection {
    feed?: FacetChoice | undefined;
    folder?: FacetChoice | undefined;
    author?: FacetChoice | undefined;
    topic?: FacetChoice | undefined;
    date?: FacetChoice | undefined;
    state?: FacetChoice | undefined;
    media?: FacetChoice | undefined;
    signal?: FacetChoice | undefined;
    length?: FacetChoice | undefined;
}

const DAY_MS = 86_400_000;

function isoDay(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

function quoted(term: string): string {
    return `"${term.replaceAll('"', '').trim()}"`;
}

function dateOperators(bucket: string, now: number): string[] {
    const today = Math.floor(now / DAY_MS) * DAY_MS;
    switch (bucket) {
        case 'today':
            return [`after:${isoDay(today)}`, `before:${isoDay(today)}`];
        case 'week':
            return [`after:${isoDay(today - WEEK_START_DAYS_AGO * DAY_MS)}`, `before:${isoDay(today - DAY_MS)}`];
        case 'month':
            return [
                `after:${isoDay(today - MONTH_START_DAYS_AGO * DAY_MS)}`,
                `before:${isoDay(today - MONTH_MIDPOINT_DAYS_AGO * DAY_MS)}`,
            ];
        case 'older':
            return [`before:${isoDay(today - OLDER_THAN_DAYS_AGO * DAY_MS)}`];
        default:
            return [];
    }
}

/** Compose the server query for the current text + facet selection. */
export function composeFacetQuery(text: string, selection: FacetSelection, now = Date.now()): string {
    const parts: string[] = [];
    const trimmed = text.trim();
    if (trimmed) parts.push(trimmed);
    if (selection.feed) parts.push(`feed:${quoted(selection.feed.label)}`);
    if (selection.folder) parts.push(`folder:${quoted(selection.folder.label)}`);
    if (selection.author) parts.push(`author:${quoted(selection.author.label)}`);
    if (selection.topic) parts.push(`topic:${quoted(selection.topic.value)}`);
    if (selection.date) parts.push(...dateOperators(selection.date.value, now));
    if (selection.state) parts.push(`is:${selection.state.value}`);
    if (selection.media?.value === 'image') parts.push('has:image');
    if (selection.signal?.value === 'popular') parts.push('is:popular');
    if (selection.length) parts.push(`len:${selection.length.value}`);
    return parts.join(' ');
}

/** Toggle one dimension value; clicking the active value clears it. */
export function toggleFacetChoice(
    selection: FacetSelection,
    dimension: keyof FacetSelection,
    choice: FacetChoice,
): FacetSelection {
    const current = selection[dimension];
    const next = { ...selection };
    if (current?.value === choice.value) delete next[dimension];
    else next[dimension] = choice;
    return next;
}
