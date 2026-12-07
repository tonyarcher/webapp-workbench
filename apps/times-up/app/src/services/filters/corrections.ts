/**
 * Correction/retraction patterns for list-row badges (L5). Conservative by
 * design: bare 'updated' and bare 'withdrawn' do not fire. Priority is
 * retraction > correction > clarification > update, searched in title then
 * summary within a kind. Mirrors timesupapi/corrections/CorrectionPatterns.kt;
 * keep the two in step.
 */
import type { Article } from '../../packages/core/types';

const MAX_MATCHED_LABEL_CHARS = 80;

export type CorrectionKind = 'retraction' | 'correction' | 'clarification' | 'update';

export interface CorrectionSignal {
    kind: CorrectionKind;
    label: string;
    matched: string;
}

export const CORRECTION_LABELS: Record<CorrectionKind, string> = {
    retraction: 'Retracted',
    correction: 'Correction',
    clarification: 'Clarification',
    update: 'Updated',
};

const RETRACTION = /\bretract\w*\b|\b(?:story|article|report) (?:has been|was) withdrawn\b|\bwe (?:have )?withdrawn\b/i;
const CORRECTION =
    /\bcorrections?\s*:|\bcorrections? issued\b|\b(?:issued|makes?|made|publishes?) a corrections?\b|\bcorrects\b|\b(?:was|has been) corrected\b|\bcorrected\s*:|\berrata?\b/i;
const CLARIFICATION =
    /\bclarifications?\s*:|\bclarif\w*\s+that\b|\beditor'?s note\b|\ban earlier version\b|\bprevious version of (?:this|the) (?:article|story)\b/i;
const UPDATE = /^\s*updated?\s*:|\bthis (?:article|story) (?:has been|was) updated\b/i;

const KINDS: ReadonlyArray<readonly [CorrectionKind, RegExp]> = [
    ['retraction', RETRACTION],
    ['correction', CORRECTION],
    ['clarification', CLARIFICATION],
    ['update', UPDATE],
];

/** One conservative correction signal per row, or null when nothing matches. */
export function detectCorrection(article: Pick<Article, 'title' | 'summary'>): CorrectionSignal | null {
    const fields = [article.title, article.summary].filter((f): f is string => !!f && f.trim().length > 0);
    for (const [kind, pattern] of KINDS) {
        for (const field of fields) {
            const matched = field.match(pattern)?.[0];
            if (matched)
                return {
                    kind,
                    label: CORRECTION_LABELS[kind],
                    matched: matched.trim().slice(0, MAX_MATCHED_LABEL_CHARS),
                };
        }
    }
    return null;
}
