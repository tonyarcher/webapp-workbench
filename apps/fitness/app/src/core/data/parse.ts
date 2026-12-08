import { looksLikeCsv, parseSampleCsv } from './csv';
import { looksLikeHealthConnect, parseHealthConnectJson } from '../health/health-connect';
import type { ParseResult } from '../types';

const SKIPPED_LINE_PREVIEW_CHARS = 80;
const ZIP_MAGIC_P = 0x50;
const ZIP_MAGIC_K = 0x4b;

function parseJsonText(trimmed: string): ParseResult {
    try {
        return parseHealthConnectJson(JSON.parse(trimmed) as unknown);
    } catch {
        return {
            samples: [],
            skipped: [{ line: trimmed.slice(0, SKIPPED_LINE_PREVIEW_CHARS), reason: 'invalid json' }],
            format: 'unknown',
        };
    }
}

export function parseImportText(text: string): ParseResult {
    const trimmed = text.trim();
    if (!trimmed) {
        return { samples: [], skipped: [{ line: '', reason: 'empty' }], format: 'unknown' };
    }
    if (trimmed.charCodeAt(0) === ZIP_MAGIC_P && trimmed.charCodeAt(1) === ZIP_MAGIC_K) {
        return {
            samples: [],
            skipped: [{ line: '', reason: 'zip not supported; export JSON or CSV' }],
            format: 'unknown',
        };
    }
    if (looksLikeCsv(trimmed)) return parseSampleCsv(trimmed);
    if (looksLikeHealthConnect(trimmed) || trimmed.startsWith('{') || trimmed.startsWith('[')) {
        return parseJsonText(trimmed);
    }
    if (trimmed.includes(',')) return parseSampleCsv(trimmed);
    return {
        samples: [],
        skipped: [{ line: trimmed.slice(0, SKIPPED_LINE_PREVIEW_CHARS), reason: 'unrecognized format' }],
        format: 'unknown',
    };
}
