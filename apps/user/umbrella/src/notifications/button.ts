import { PopoverMenu, type MenuAnchor } from '../menu-popover.ts';
import { NOTIFICATIONS_STYLES } from './styles.ts';
import { createBellIcon } from './icon.ts';
import {
    formatBadgeCount,
    notificationAriaLabel,
    unreadNotificationCount,
    type NotificationEntry,
    type NotificationsHost,
} from './model.ts';
import { renderNotificationsPanel, type NotificationPanelActions } from './panel.ts';

export const NOTIFICATIONS_ELEMENT = 'wb-notifications-button';

const CLOSE_CLICK_GRACE_MS = 250;

const HTMLElementBase: typeof HTMLElement =
    typeof globalThis.HTMLElement === 'function' ? globalThis.HTMLElement : (class {} as unknown as typeof HTMLElement);

/**
 * Bell trigger with a popover inbox. Reuses the umbrella popover placement
 * and theme tokens, while notification rendering stays in its own modules.
 * Self-managed open state keeps host shells free of toggle wiring.
 */
export class WbNotificationsButton extends HTMLElementBase {
    private _open = false;
    private _anchor: MenuAnchor | null = null;
    private _host: NotificationsHost | null = null;
    private menuEl: HTMLDivElement | null = null;
    private triggerEl: HTMLButtonElement | null = null;
    private badgeEl: HTMLSpanElement | null = null;
    private root: HTMLDivElement | null = null;
    private lastCloseAt = -Infinity;

    get host(): NotificationsHost | null {
        return this._host;
    }
    set host(value: NotificationsHost | null) {
        this._host = value;
        this.paint();
    }

    get open(): boolean {
        return this._open;
    }
    set open(value: boolean) {
        if (this._open === value) return;
        this._open = value;
        if (!value) this._anchor = null;
        this.paint();
    }

    get anchor(): MenuAnchor | null {
        return this._anchor;
    }
    set anchor(value: MenuAnchor | null) {
        this._anchor = value;
        this.paint();
    }

    connectedCallback(): void {
        if (this.root) return;
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = NOTIFICATIONS_STYLES;
        shadow.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'notifications';
        shadow.appendChild(this.root);
        this.triggerEl = this.buildTrigger();
        this.root.appendChild(this.triggerEl);
        this.paint();
    }

    private readonly onNativeClose = (): void => {
        if (!this._open) return;
        this.commitClose();
    };

    private commitClose(): void {
        this._open = false;
        this._anchor = null;
        this.lastCloseAt = performance.now();
        this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
        this.paint();
    }

    private close(): void {
        if (!this._open) return;
        this._open = false;
        this._anchor = null;
        this.dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
        this.paint();
    }

    private readonly actions: NotificationPanelActions = {
        markAllRead: () => {
            this._host?.onMarkAllRead?.();
            this.dispatchEvent(new CustomEvent('mark-all-read', { bubbles: true, composed: true }));
        },
        openItem: (item: NotificationEntry) => {
            this.close();
            this._host?.onOpenItem?.(item);
            item.onOpen?.();
            this.dispatchEvent(new CustomEvent('open-item', { detail: item, bubbles: true, composed: true }));
        },
        viewAll: () => {
            this.close();
            this._host?.onViewAll?.();
            this.dispatchEvent(new CustomEvent('view-all', { bubbles: true, composed: true }));
        },
    };

    private readonly onTriggerClick = (event: MouseEvent): void => {
        // Native light-dismiss can close the popover before this click;
        // ignore that same interaction so the bell stays closed.
        if (performance.now() - this.lastCloseAt < CLOSE_CLICK_GRACE_MS) return;
        if (this._open) {
            this.close();
            return;
        }
        const anchor = PopoverMenu.anchorFromEvent(event);
        this._anchor = anchor;
        this._open = true;
        this.dispatchEvent(
            new CustomEvent('open-notifications', {
                detail: anchor,
                bubbles: true,
                composed: true,
            }),
        );
        this.paint();
    };

    private buildTrigger(): HTMLButtonElement {
        const trigger = document.createElement('button');
        trigger.className = 'bell';
        trigger.type = 'button';
        trigger.title = 'Notifications';
        trigger.setAttribute('aria-haspopup', 'dialog');
        trigger.appendChild(createBellIcon());
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.setAttribute('aria-hidden', 'true');
        badge.hidden = true;
        trigger.appendChild(badge);
        trigger.addEventListener('click', this.onTriggerClick);
        this.badgeEl = badge;
        return trigger;
    }

    private buildPanel(): HTMLDivElement {
        const menu = document.createElement('div');
        menu.className = 'menu panel';
        menu.setAttribute('role', 'dialog');
        menu.setAttribute('aria-label', 'Notifications');
        return menu;
    }

    private paint(): void {
        const root = this.root;
        const trigger = this.triggerEl;
        if (!root || !trigger) return;
        const count = unreadNotificationCount(this._host?.items);
        trigger.setAttribute('aria-label', notificationAriaLabel(count));
        trigger.setAttribute('aria-expanded', String(this._open));
        const badge = this.badgeEl;
        if (badge) {
            const badgeText = formatBadgeCount(count);
            badge.textContent = badgeText;
            badge.hidden = badgeText.length === 0;
        }

        if (this._open) {
            let menu = this.menuEl;
            if (!menu) {
                menu = this.buildPanel();
                this.menuEl = menu;
                root.appendChild(menu);
            }
            renderNotificationsPanel(menu, this._host, this.actions);
            const fallback = trigger.getBoundingClientRect();
            const anchor = this._anchor ?? { x: fallback.left, y: fallback.bottom };
            PopoverMenu.forNode(menu, this.onNativeClose).sync(true, anchor);
            return;
        }

        const menu = this.menuEl;
        if (menu) {
            this.menuEl = null;
            PopoverMenu.forNode(menu, this.onNativeClose).sync(false, null);
            menu.remove();
        }
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'wb-notifications-button': WbNotificationsButton;
    }
}

export function registerNotificationsButton(): void {
    if (globalThis.customElements?.get(NOTIFICATIONS_ELEMENT) === undefined) {
        globalThis.customElements?.define(NOTIFICATIONS_ELEMENT, WbNotificationsButton);
    }
}

registerNotificationsButton();
