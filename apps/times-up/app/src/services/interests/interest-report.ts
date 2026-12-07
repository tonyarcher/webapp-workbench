import type { InterestImportReport, InterestReportImportResult, InterestReportRow } from '../api/system/api-interests';

const MAX_CONFLICTS_SHOWN = 3;
const TEXT_REPORT_HEADER_LINE_COUNT = 3;
const BASE_FIELD_COUNT = 8;
const EXTENDED_FIELD_COUNT = 12;
const MAX_REASON_LENGTH = 32;
const MAX_SKIP_REASON_LENGTH = 255;

export const INTEREST_REPORT_VERSION = 1;

const KINDS = new Set(['TOPIC', 'ENTITY', 'PLACE', 'SOURCE']);
const DECISIONS = new Set(['accepted', 'disabled', 'pending', 'skipped']);
const HEADER = 'kind\tlabel\tkey\tdecision\treason\tweight\thost\tfeedUrl\teditedAt\tlastHitAt\tskippedAt\tskipReason';
const LEGACY_HEADER = 'kind\tlabel\tkey\tdecision\treason\tweight\thost\tfeedUrl';
const CELL_ESCAPE = /\\([\\tnr])/g;

/** Parse the R16/R26 JSON or tab-separated report without rendering any values as markup. */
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
                row.editedAt?.toString() ?? '',
                row.lastHitAt?.toString() ?? '',
                row.skippedAt?.toString() ?? '',
                cell(row.skipReason ?? ''),
            ].join('\t'),
        );
    }
    return lines.join('\n') + '\n';
}

export function describeInterestImport(result: InterestReportImportResult): string {
    const summary = `Imported ${result.imported} interest records.`;
    if (result.conflicts.length === 0) return summary;
    const labels = result.conflicts
        .slice(0, MAX_CONFLICTS_SHOWN)
        .map((conflict) => conflict.label)
        .join(', ');
    const remaining =
        result.conflicts.length > MAX_CONFLICTS_SHOWN ? `, +${result.conflicts.length - MAX_CONFLICTS_SHOWN} more` : '';
    return `${summary} Kept ${result.conflicts.length} local records unchanged: ${labels}${remaining}.`;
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
        lines.length < TEXT_REPORT_HEADER_LINE_COUNT ||
        lines[0] !== `version\t${INTEREST_REPORT_VERSION}` ||
        generatedAtLine?.startsWith('generatedAt\t') !== true
    ) {
        return null;
    }
    if (lines[2] !== HEADER && lines[2] !== LEGACY_HEADER) return null;
    const generatedAtText = generatedAtLine.slice('generatedAt\t'.length);
    if (!generatedAtText.trim()) return null;
    const generatedAt = Number(generatedAtText);
    if (!isTimestamp(generatedAt)) return null;
    const rows: InterestReportRow[] = [];
    for (const line of lines.slice(TEXT_REPORT_HEADER_LINE_COUNT)) {
        const row = rowFromCells(line.split('\t'));
        if (!row) return null;
        rows.push(row);
    }
    if (!uniqueRows(rows)) return null;
    return { version: INTEREST_REPORT_VERSION, generatedAt, rows };
}

function rowFromCells(fields: string[]): InterestReportRow | null {
    if ((fields.length !== BASE_FIELD_COUNT && fields.length !== EXTENDED_FIELD_COUNT) || !(fields[5] ?? '').trim())
        return null;
    return validRow({
        kind: uncell(fields[0] ?? ''),
        label: uncell(fields[1] ?? ''),
        key: uncell(fields[2] ?? ''),
        decision: uncell(fields[3] ?? ''),
        reason: uncell(fields[4] ?? ''),
        weight: Number(fields[5] ?? 0),
        host: uncell(fields[6] ?? '') || null,
        feedUrl: uncell(fields[7] ?? '') || null,
        editedAt: timestampCell(fields[8]),
        lastHitAt: timestampCell(fields[9]),
        skippedAt: timestampCell(fields[10]),
        skipReason: fields.length === EXTENDED_FIELD_COUNT ? uncell(fields[11] ?? '') || null : null,
    });
}

function timestampCell(value: string | undefined): number | null | undefined {
    if (value === undefined) return undefined;
    if (!value.trim()) return null;
    return Number(value);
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
    const editedAt = value['editedAt'];
    const lastHitAt = value['lastHitAt'];
    const skippedAt = value['skippedAt'];
    const skipReason = value['skipReason'];
    if (typeof kind !== 'string' || !KINDS.has(kind)) return null;
    if (typeof label !== 'string' || !label.trim()) return null;
    if (typeof key !== 'string' || typeof decision !== 'string' || !DECISIONS.has(decision)) return null;
    if (kind !== 'SOURCE' && (decision === 'pending' || decision === 'skipped')) return null;
    if (typeof reason !== 'string' || reason.length > MAX_REASON_LENGTH) return null;
    if (typeof weight !== 'number' || !Number.isFinite(weight)) return null;
    if (host != null && typeof host !== 'string') return null;
    if (feedUrl != null && typeof feedUrl !== 'string') return null;
    if (!optionalTimestamp(editedAt) || !optionalTimestamp(lastHitAt) || !optionalTimestamp(skippedAt)) return null;
    if (skipReason != null && (typeof skipReason !== 'string' || skipReason.length > MAX_SKIP_REASON_LENGTH))
        return null;
    return {
        kind,
        label,
        key,
        decision,
        reason,
        weight,
        host: typeof host === 'string' && host ? host : null,
        feedUrl: typeof feedUrl === 'string' && feedUrl ? feedUrl : null,
        ...(editedAt != null ? { editedAt } : {}),
        ...(lastHitAt != null ? { lastHitAt } : {}),
        ...(skippedAt != null ? { skippedAt } : {}),
        ...(skipReason != null ? { skipReason } : {}),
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

function optionalTimestamp(value: unknown): value is number | null | undefined {
    return value == null || isTimestamp(value);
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
