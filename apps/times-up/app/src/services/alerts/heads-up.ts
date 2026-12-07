import type { Article } from '../../packages/core/types';

const STRONG_SCORE = 0.7;
const GROWING_CLUSTER = 1.2;
const AFFINITY_SIGNAL = 0.5;

/**
 * One-line "why this matters" cue from learned metadata only. Never reads body.
 * Priority: unread state, front-page worthy/interest, cluster growth/label, affinity.
 */
export function headsUpLine(article: Article): string | null {
    const parts: string[] = [];
    if (article.read === 0) parts.push('Unread');
    const worthy = article.scores?.worthy ?? 0;
    const interest = article.scores?.interest ?? 0;
    if (worthy >= STRONG_SCORE && interest >= STRONG_SCORE) parts.push('High worthy + interest');
    else if (worthy >= STRONG_SCORE) parts.push('High worthy');
    else if (interest >= STRONG_SCORE) parts.push('High interest');
    const growth = article.clusterGrowth ?? 0;
    const label = article.clusterLabel?.trim();
    if (label && growth >= GROWING_CLUSTER) parts.push(`Growing: ${label}`);
    else if (label) parts.push(`Cluster: ${label}`);
    const affinity = article.affinity ?? 0;
    if (affinity >= AFFINITY_SIGNAL) parts.push('Affinity match');
    if (parts.length === 0) return null;
    return parts.join(' · ');
}
