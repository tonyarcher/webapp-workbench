import { ApiDomain } from '../api-domain';

export interface PublishPageInput {
    slug: string;
    title: string;
    html: string;
    boardId?: string | undefined;
}

export interface PublishPageResult {
    slug: string;
    token: string;
}

export interface PublishedPageMine {
    slug: string;
    title: string;
    boardId: string | null;
    createdAt: number;
}

export interface WeeklyPicksResult {
    enabled: boolean;
    slug?: string | null;
    /** Returned once at enable/regenerate; the stored token is hashed. */
    token?: string | null;
    path?: string | null;
}

/** Personal reading pages: publish a static board snapshot, list, revoke. */
export class ReadingPageApi extends ApiDomain {
    publish(input: PublishPageInput): Promise<PublishPageResult> {
        return this.post('/reading-page', input);
    }

    mine(): Promise<PublishedPageMine[]> {
        return this.get('/reading-page/mine');
    }

    revoke(slug: string): Promise<{ ok: true }> {
        return this.del(`/reading-page/${encodeURIComponent(slug)}`);
    }

    weeklyStatus(): Promise<WeeklyPicksResult> {
        return this.get('/weekly-picks');
    }

    enableWeeklyPicks(slug: string): Promise<WeeklyPicksResult> {
        return this.post('/weekly-picks/enable', { slug });
    }

    disableWeeklyPicks(): Promise<void> {
        return this.post('/weekly-picks/disable', {});
    }

    regenerateWeeklyPicks(): Promise<WeeklyPicksResult> {
        return this.post('/weekly-picks/regenerate', {});
    }
}

export const readingPageApi = new ReadingPageApi();
