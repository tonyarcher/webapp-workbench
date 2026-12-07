import type { Article } from '../../../packages/core/types';
import { ApiDomain } from '../api-domain';

/** One keyword alert and the unread articles it currently matches. */
export interface AlertGroup {
    id: string;
    title: string;
    query: string;
    alertPush: boolean;
    hits: Article[];
}

/** Recent article counts for one window, keyed by feed id. */
export interface RecentCounts {
    days: number;
    feeds: Record<string, number>;
    dupes: Record<string, number>;
}

/** Keyword alerts and the recent-count window they read. */
export class AlertsApi extends ApiDomain {
    async recentCounts(days: number): Promise<RecentCounts> {
        const res = await this.get<{
            days: number;
            feeds: Array<{ feedId: string; count: number; dupeCount?: number }>;
        }>(`/library/recent?days=${days}`);
        return {
            days: res.days,
            feeds: Object.fromEntries((res.feeds ?? []).map((f) => [f.feedId, f.count])),
            dupes: Object.fromEntries((res.feeds ?? []).map((f) => [f.feedId, f.dupeCount ?? 0])),
        };
    }

    async alerts(): Promise<AlertGroup[]> {
        const res = await this.get<{ alerts?: AlertGroup[] }>('/alerts');
        return Array.isArray(res?.alerts) ? res.alerts : [];
    }
}

export const alertsApi = new AlertsApi();
