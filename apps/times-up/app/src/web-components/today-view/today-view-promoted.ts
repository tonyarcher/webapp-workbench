import { type LaneRow } from '../../services/api/system/api-interests';
import { getScopedItem, setScopedItem } from '../../services/account-scope';
import { element } from './today-view-dom';
import { articleDetailApi } from '../../services/api';
import { interestsApi } from '../../services/api/system/api-interests';
import { promotedLaneKey, queryClient } from '../../packages/data/query';

export class TodayPromotedController {
    private rows: LaneRow[] = [];
    private dismissed: Set<string>;
    private readonly today: () => Date;
    private readonly changed: () => void;

    constructor(today: () => Date, changed: () => void) {
        this.today = today;
        this.changed = changed;
        this.dismissed = loadDismissedLane(laneDayKey(today()));
    }

    reset(date: Date): void {
        this.dismissed = loadDismissedLane(laneDayKey(date));
    }

    async load(force = false): Promise<LaneRow[]> {
        if (force) {
            await queryClient.invalidateQueries({ queryKey: promotedLaneKey() });
        }
        this.rows = await queryClient
            .fetchQuery({
                queryKey: promotedLaneKey(),
                queryFn: () => interestsApi.lane().then((lane) => lane.rows),
            })
            .catch(() => []);
        return this.rows;
    }

    build(open: (row: LaneRow) => void): HTMLElement | null {
        const visible = this.rows.filter((row) => !this.dismissed.has(row.articleId));
        if (!visible.length) return null;
        const section = element('section', 'today-section promoted-section');
        section.appendChild(element('h3', 'section-head', 'Promoted today'));
        const list = element('div', 'promoted-list');
        for (const row of visible) list.appendChild(promotedRow(row, open, this.dismiss));
        section.appendChild(list);
        return section;
    }

    private readonly dismiss = (articleId: string): void => {
        this.dismissed = new Set(this.dismissed).add(articleId);
        saveDismissedLane(laneDayKey(this.today()), this.dismissed);
        this.changed();
    };
}

export async function openPromotedArticle(host: HTMLElement, row: LaneRow): Promise<void> {
    try {
        const article = await articleDetailApi.byId(row.articleId);
        if (!host.isConnected) return;
        host.dispatchEvent(
            new CustomEvent('open-article', {
                detail: { article, index: 0, items: [article] },
                bubbles: true,
                composed: true,
            }),
        );
    } catch {
        // A promoted source may have disappeared since the lane was built.
    }
}

function laneDayKey(date: Date): string {
    return date.toISOString().slice(0, 10);
}

function loadDismissedLane(day: string): Set<string> {
    try {
        const parsed = JSON.parse(getScopedItem('times-up:promoted-dismissed:' + day) ?? '[]') as unknown;
        return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
    } catch {
        return new Set();
    }
}

function saveDismissedLane(day: string, ids: ReadonlySet<string>): void {
    try {
        setScopedItem('times-up:promoted-dismissed:' + day, JSON.stringify([...ids]));
    } catch {
        // Dismissal still works for the current view when storage is unavailable.
    }
}

function promotedRow(row: LaneRow, open: (row: LaneRow) => void, dismiss: (id: string) => void): HTMLElement {
    const item = element('article', 'promoted-row');
    const copy = element('div', 'promoted-copy');
    const title = element('button', 'promoted-title', row.title);
    title.type = 'button';
    title.addEventListener('click', () => open(row));
    copy.appendChild(title);
    copy.appendChild(element('span', 'promoted-reason', row.reason));
    if (row.highlight) copy.appendChild(element('span', 'promoted-highlight', row.highlight));
    item.appendChild(copy);
    const button = element('button', 'promoted-dismiss', 'Dismiss');
    button.type = 'button';
    button.setAttribute('aria-label', 'Dismiss ' + row.title);
    button.addEventListener('click', () => dismiss(row.articleId));
    item.appendChild(button);
    return item;
}
