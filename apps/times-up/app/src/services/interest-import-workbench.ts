export type InterestImportKind = 'topics' | 'sources';
export type ReviewDisposition = 'accept' | 'skip' | 'quarantine';

export interface InterestImportRow {
    id: string;
    kind: InterestImportKind;
    label: string;
    key: string;
    count: number;
    disposition: ReviewDisposition;
    reason: string | null;
    overridden: boolean;
}

export interface InterestImportKindSummary {
    count: number;
    unique: number;
    duplicates: number;
    quarantined: number;
}

export interface InterestImportReview {
    topics: InterestImportKindSummary;
    sources: InterestImportKindSummary;
    rows: InterestImportRow[];
}

export interface InterestImportFilter {
    text: string;
    kind: 'all' | InterestImportKind;
    disposition: 'all' | ReviewDisposition;
}

export interface InterestImportOverride {
    kind: InterestImportKind;
    label: string;
}

export interface InterestImportPayload {
    topics: string;
    sources: string;
    overrides: InterestImportOverride[];
}

const MAX_LINE = 200;
const MAX_BATCH = 5_000;
const QUARANTINE_LABEL_LEN = 80;

/** Parse the two Google News lists without writing or reading application state. */
export function parseInterestImport(topicsText: string, sourcesText: string): InterestImportReview {
    const topics = parseList(topicsText, 'topics');
    const sources = parseList(sourcesText, 'sources');
    return {
        topics: topics.summary,
        sources: sources.summary,
        rows: [...topics.rows, ...sources.rows],
    };
}

export function setReviewDisposition(
    review: InterestImportReview,
    id: string,
    disposition: ReviewDisposition,
): InterestImportReview {
    return {
        ...review,
        rows: review.rows.map((row) => {
            if (row.id !== id) return row;
            const overridden = disposition === 'accept' && row.reason !== null;
            return { ...row, disposition, overridden };
        }),
    };
}

export function acceptAllReviewKind(review: InterestImportReview, kind: InterestImportKind): InterestImportReview {
    return {
        ...review,
        rows: review.rows.map((row) =>
            row.kind === kind && row.reason === null ? { ...row, disposition: 'accept', overridden: false } : row,
        ),
    };
}

export function filterReviewRows(review: InterestImportReview, filter: InterestImportFilter): InterestImportRow[] {
    const text = filter.text.trim().toLowerCase();
    return review.rows.filter((row) => {
        if (filter.kind !== 'all' && row.kind !== filter.kind) return false;
        if (filter.disposition !== 'all' && row.disposition !== filter.disposition) return false;
        if (!text) return true;
        return `${row.label}\t${row.key}\t${row.reason ?? ''}`.toLowerCase().includes(text);
    });
}

export function buildInterestImportPayload(review: InterestImportReview): InterestImportPayload {
    const lines: Record<InterestImportKind, string[]> = { topics: [], sources: [] };
    const overrides: InterestImportOverride[] = [];
    for (const row of review.rows) {
        if (row.disposition !== 'accept') continue;
        if (row.overridden) {
            overrides.push({ kind: row.kind, label: row.label.slice(0, MAX_LINE) });
            continue;
        }
        for (let index = 0; index < row.count; index += 1) lines[row.kind].push(row.label);
    }
    return {
        topics: lines.topics.join('\n'),
        sources: lines.sources.join('\n'),
        overrides,
    };
}

export function hasAcceptedInterestRows(review: InterestImportReview): boolean {
    return review.rows.some((row) => row.disposition === 'accept');
}

export function acceptedInterestCount(review: InterestImportReview): number {
    return review.rows.filter((row) => row.disposition === 'accept').length;
}

export function reviewLabel(row: InterestImportRow): string {
    return row.label.length > QUARANTINE_LABEL_LEN ? `${row.label.slice(0, QUARANTINE_LABEL_LEN)}…` : row.label;
}

interface ParsedList {
    summary: InterestImportKindSummary;
    rows: InterestImportRow[];
}

function parseList(text: string, kind: InterestImportKind): ParsedList {
    const lines = text.split(/\r\n|\r|\n/).slice(0, MAX_BATCH);
    const rows: InterestImportRow[] = [];
    const validByKey = new Map<string, number>();
    let duplicates = 0;
    let quarantined = 0;
    let count = 0;
    for (const raw of lines) {
        const label = normalize(raw);
        if (!label) continue;
        count += 1;
        const reason = quarantineReason(label);
        if (reason) {
            rows.push(quarantinedRow(kind, label, reason, quarantined));
            quarantined += 1;
            continue;
        }
        const key = casefold(label);
        const position = validByKey.get(key);
        if (position !== undefined) {
            const existing = rows[position];
            if (!existing) continue;
            rows[position] = { ...existing, count: existing.count + 1 };
            duplicates += 1;
        } else {
            validByKey.set(key, rows.length);
            rows.push({
                id: `${kind}:valid:${key}`,
                kind,
                label,
                key,
                count: 1,
                disposition: 'accept',
                reason: null,
                overridden: false,
            });
        }
    }
    return {
        summary: { count, unique: validByKey.size, duplicates, quarantined },
        rows,
    };
}

function quarantinedRow(kind: InterestImportKind, label: string, reason: string, index: number): InterestImportRow {
    return {
        id: `${kind}:quarantine:${index}`,
        kind,
        label,
        key: casefold(label),
        count: 1,
        disposition: 'quarantine',
        reason,
        overridden: false,
    };
}

function quarantineReason(label: string): string | null {
    if (label.length > MAX_LINE) return `Line exceeds ${MAX_LINE} characters.`;
    if (/https?:\/\//i.test(label)) return 'URLs are not follow labels.';
    if (/^[\p{N}\s]+$/u.test(label)) return 'Digits-only labels are not useful follows.';
    return null;
}

function normalize(value: string): string {
    return value.normalize('NFKC').trim().replace(/\s+/g, ' ');
}

function casefold(value: string): string {
    return normalize(value).toLowerCase().replace(/ß/g, 'ss');
}
