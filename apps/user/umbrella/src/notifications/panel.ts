import {
    DEFAULT_EMPTY_TEXT,
    DEFAULT_VIEW_ALL_LABEL,
    formatNotificationTime,
    normalizeNotifications,
    unreadNotificationCount,
    visibleNotifications,
    type NotificationEntry,
    type NotificationsHost,
} from './model.ts';

export interface NotificationPanelActions {
    markAllRead: () => void;
    openItem: (item: NotificationEntry) => void;
    viewAll: () => void;
}

function makeElement<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text?: string,
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function buildHeader(host: NotificationsHost | null, actions: NotificationPanelActions): HTMLElement {
    const head = makeElement('div', 'menu-head');
    const title = makeElement('h2', 'title', 'Notifications');
    head.appendChild(title);
    const unread = unreadNotificationCount(host?.items);
    if (unread > 0 && host?.onMarkAllRead) {
        const markAll = makeElement('button', 'link-button', 'Mark all read');
        markAll.type = 'button';
        markAll.addEventListener('click', () => actions.markAllRead());
        head.appendChild(markAll);
    }
    return head;
}

function buildItemContent(item: NotificationEntry): HTMLElement {
    const content = makeElement('div', 'item-content');
    const title = makeElement('span', 'item-title');
    if (item.unread === true) {
        const unread = makeElement('span', 'visually-hidden', 'Unread: ');
        title.appendChild(unread);
    }
    title.appendChild(document.createTextNode(item.title));
    content.appendChild(title);
    if (item.body !== undefined && item.body.length > 0) {
        content.appendChild(makeElement('span', 'item-body', item.body));
    }
    if (item.timestamp !== undefined) {
        const timeText = formatNotificationTime(item.timestamp);
        if (timeText.length > 0) content.appendChild(makeElement('span', 'item-time', timeText));
    }
    return content;
}

function buildItemRow(
    item: NotificationEntry,
    host: NotificationsHost | null,
    actions: NotificationPanelActions,
): HTMLLIElement {
    const row = makeElement('li', '');
    const interactive = item.onOpen !== undefined || host?.onOpenItem !== undefined;
    const itemNode = interactive ? makeElement('button', 'item') : makeElement('div', 'item');
    if (itemNode instanceof HTMLButtonElement) itemNode.type = 'button';
    if (item.unread === true) itemNode.classList.add('unread');
    const dot = makeElement('span', 'dot');
    dot.setAttribute('aria-hidden', 'true');
    itemNode.append(dot, buildItemContent(item));
    if (interactive) itemNode.addEventListener('click', () => actions.openItem(item));
    row.appendChild(itemNode);
    return row;
}

/** Fill a notification panel with header, state or list, and footer. */
export function renderNotificationsPanel(
    container: HTMLElement,
    host: NotificationsHost | null,
    actions: NotificationPanelActions,
): void {
    container.replaceChildren();
    container.appendChild(buildHeader(host, actions));

    const error = host?.error ?? null;
    if (error !== null && error.length > 0) {
        const errorNode = makeElement('p', 'state error', error);
        errorNode.setAttribute('role', 'alert');
        container.appendChild(errorNode);
        return;
    }
    if (host?.loading === true) {
        const loading = makeElement('p', 'state', 'Loading notifications…');
        loading.setAttribute('role', 'status');
        container.appendChild(loading);
        return;
    }

    const normalized = normalizeNotifications(host?.items);
    if (normalized.length === 0) {
        const empty = makeElement('p', 'state', host?.emptyText ?? DEFAULT_EMPTY_TEXT);
        empty.setAttribute('role', 'status');
        container.appendChild(empty);
    } else {
        const visible = visibleNotifications(normalized);
        const list = makeElement('ul', 'list');
        for (const item of visible) {
            list.appendChild(buildItemRow(item, host, actions));
        }
        container.appendChild(list);
        if (normalized.length > visible.length) {
            const note = makeElement(
                'p',
                'truncated',
                'Showing ' + visible.length + ' of ' + normalized.length + ' notifications.',
            );
            container.appendChild(note);
        }
    }

    if (host?.onViewAll) {
        const footer = makeElement('div', 'menu-footer');
        const viewAll = makeElement('button', 'view-all', host.viewAllLabel ?? DEFAULT_VIEW_ALL_LABEL);
        viewAll.type = 'button';
        viewAll.addEventListener('click', () => actions.viewAll());
        footer.appendChild(viewAll);
        container.appendChild(footer);
    }
}
