import type { InterestImportReport, InterestReportRow } from './api-interests';

export const INTEREST_REPORT_VERSION = 1;

const KINDS = new Set(['TOPIC', 'ENTITY', 'PLACE', 'SOURCE']);
const DECISIONS = new Set(['accepted', 'disabled']);
const HEADER = 'kind\tlabel\tkey\tdecision\treason\tweight\thost\tfeedUrl';
const CELL_ESCAPE = /\\([\\tnr])/g;

/** Parse the R26 JSON or tab-separated report without rendering any values as markup. */
export function parseInterestReport(text: string): InterestImportReport | null {
    if (!text.trim()) return null;
    const normalized = text.replace(/^\r?\n+/, '').replace(/(?:\r?\n)+$/, '');
    const jsonText = normalized.trim();
    return jsonText.startsWith('{') ? parseJsonReport(jsonText) : parseTextReport(normalized);
}

export function interestReportToText(report: InterestImportReport): string {
    const lines = [`version\t${report.version}`, `generatedAt\t${report.generatedAt}`, HEADER];
    for (const row of report.rows) {
        lines.push(
            [
                cell(row.kind),
                cell(row.label),
                cell(row.key),
                cell(row.decision),
                cell(row.reason),
                String(row.weight),
                cell(row.host ?? ''),
                cell(row.feedUrl ?? ''),
            ].join('\t'),
        );
    }
    return lines.join('\n') + '\n';
}

function parseJsonReport(text: string): InterestImportReport | null {
    try {
        const value: unknown = JSON.parse(text);
        if (!isRecord(value)) return null;
        const generatedAt = value['generatedAt'];
        if (value['version'] !== INTEREST_REPORT_VERSION || !isTimestamp(generatedAt)) return null;
        const candidates = value['rows'];
        if (!Array.isArray(candidates)) return null;
        const rows: InterestReportRow[] = [];
        for (const candidate of candidates) {
            const row = validRow(candidate);
            if (!row) return null;
            rows.push(row);
        }
        if (!uniqueRows(rows)) return null;
        return { version: INTEREST_REPORT_VERSION, generatedAt, rows };
    } catch {
        return null;
    }
}

function parseTextReport(text: string): InterestImportReport | null {
    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
    const generatedAtLine = lines[1];
    if (
        lines.length < 3 ||
        lines[0] !== `version\t${INTEREST_REPORT_VERSION}` ||
        generatedAtLine?.startsWith('generatedAt\t') !== true
    ) {
        return null;
    }
    if (lines[2] !== HEADER) return null;
    const generatedAtText = generatedAtLine.slice('generatedAt\t'.length);
    if (!generatedAtText.trim()) return null;
    const generatedAt = Number(generatedAtText);
    if (!isTimestamp(generatedAt)) return null;
    const rows: InterestReportRow[] = [];
    for (const line of lines.slice(3)) {
        const row = rowFromCells(line.split('\t'));
        if (!row) return null;
        rows.push(row);
    }
    if (!uniqueRows(rows)) return null;
    return { version: INTEREST_REPORT_VERSION, generatedAt, rows };
}

function rowFromCells(fields: string[]): InterestReportRow | null {
    if (fields.length !== 8 || !(fields[5] ?? '').trim()) return null;
    return validRow({
        kind: uncell(fields[0] ?? ''),
        label: uncell(fields[1] ?? ''),
        key: uncell(fields[2] ?? ''),
        decision: uncell(fields[3] ?? ''),
        reason: uncell(fields[4] ?? ''),
        weight: Number(fields[5] ?? 0),
        host: uncell(fields[6] ?? '') || null,
        feedUrl: uncell(fields[7] ?? '') || null,
    });
}

function validRow(value: unknown): InterestReportRow | null {
    if (!isRecord(value)) return null;
    const kind = value['kind'];
    const label = value['label'];
    const key = value['key'];
    const decision = value['decision'];
    const reason = value['reason'];
    const weight = value['weight'];
    const host = value['host'];
    const feedUrl = value['feedUrl'];
    if (typeof kind !== 'string' || !KINDS.has(kind)) return null;
    if (typeof label !== 'string' || !label.trim()) return null;
    if (typeof key !== 'string' || typeof decision !== 'string' || !DECISIONS.has(decision)) return null;
    if (typeof reason !== 'string' || reason.length > 32) return null;
    if (typeof weight !== 'number' || !Number.isFinite(weight)) return null;
    if (host != null && typeof host !== 'string') return null;
    if (feedUrl != null && typeof feedUrl !== 'string') return null;
    return {
        kind,
        label,
        key,
        decision,
        reason,
        weight,
        host: typeof host === 'string' && host ? host : null,
        feedUrl: typeof feedUrl === 'string' && feedUrl ? feedUrl : null,
    };
}

function uniqueRows(rows: InterestReportRow[]): boolean {
    const seen = new Set<string>();
    for (const row of rows) {
        const identity = row.kind + '\t' + row.key;
        if (seen.has(identity)) return false;
        seen.add(identity);
    }
    return true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function cell(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
}

function uncell(value: string): string {
    return value.replace(CELL_ESCAPE, (_match: string, escape: string) => {
        switch (escape) {
            case '\\':
                return '\\';
            case 't':
                return '\t';
            case 'n':
                return '\n';
            default:
                return '\r';
        }
    });
}
