/**
 * Figure parsing with unit normalization (M5). Mirrors the server
 * NumberParser so provenance chips and the numbers view cannot disagree;
 * keep the two in step. A match needs a currency prefix or a unit/scale
 * suffix — bare numbers are not figures worth receipts.
 */

const TWO_DECIMAL_SCALE = 100;
const THOUSAND = 1_000;
const MILLION = 1_000_000;
const BILLION = 1_000_000_000;
export interface ParsedNumber {
    raw: string;
    value: number;
    unit: string;
    normalized: string;
}

const FIGURE =
    /(\$|€|£|USD|EUR|GBP)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(%|percent|million|billion|trillion|thousand|points?|years?|days?)?/gi;

const SCALES: Record<string, number> = {
    thousand: THOUSAND,
    million: MILLION,
    billion: BILLION,
    trillion: 1_000_000_000_000,
};

function canonicalUnit(currency: string, suffix: string): string {
    const cur = currency.trim();
    if (cur) {
        if (cur === '$' || cur.toUpperCase() === 'USD') return 'USD';
        if (cur === '€' || cur.toUpperCase() === 'EUR') return 'EUR';
        if (cur === '£' || cur.toUpperCase() === 'GBP') return 'GBP';
        return cur.toUpperCase();
    }
    const lower = suffix.toLowerCase();
    if (lower === '%' || lower === 'percent') return '%';
    if (lower in SCALES) return '';
    if (lower === 'points') return 'point';
    if (lower === 'years') return 'year';
    if (lower === 'days') return 'day';
    return lower;
}

export function parseNumbers(sentence: string): ParsedNumber[] {
    const seen = new Set<string>();
    const out: ParsedNumber[] = [];
    for (const match of sentence.matchAll(FIGURE)) {
        const [, currency = '', digits = '', suffix = ''] = match;
        if (!currency && !suffix) continue;
        const scale = SCALES[suffix.toLowerCase()] ?? 1;
        const value = Number(digits.replaceAll(',', '')) * scale;
        const unit = canonicalUnit(currency, suffix);
        const normalized = String(Math.round(value * TWO_DECIMAL_SCALE) / TWO_DECIMAL_SCALE);
        const key = `${normalized}|${unit}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ raw: match[0].trim(), value, unit, normalized });
    }
    return out;
}

function trimNumber(v: number): string {
    return String(Math.round(v * TWO_DECIMAL_SCALE) / TWO_DECIMAL_SCALE);
}

/** Compact display: 365000000000 USD -> '365B USD', 42 % -> '42%'. */
export function formatNumberValue(parsed: ParsedNumber): string {
    const v = parsed.value;
    let shown: string;
    if (v >= BILLION) shown = `${trimNumber(v / BILLION)}B`;
    else if (v >= MILLION) shown = `${trimNumber(v / MILLION)}M`;
    else if (v >= THOUSAND) shown = `${trimNumber(v / THOUSAND)}K`;
    else shown = trimNumber(v);
    if (parsed.unit === '%') return `${shown}%`;
    return parsed.unit ? `${shown} ${parsed.unit}` : shown;
}
