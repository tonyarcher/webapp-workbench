import '../setup';
import { expect } from '@esm-bundle/chai';
import 'gateway-umbrella';
import type { NotificationsHost, WbNotificationsButton } from 'gateway-umbrella';

const EXPECTED_VISIBLE_ITEMS = 20;
const MANY_ITEMS = 25;

function bell(button: WbNotificationsButton): HTMLButtonElement {
    return button.shadowRoot!.querySelector<HTMLButtonElement>('.bell')!;
}

function panel(button: WbNotificationsButton): HTMLElement | null {
    return button.shadowRoot!.querySelector<HTMLElement>('.menu.panel');
}

function mount(host: NotificationsHost | null = null): WbNotificationsButton {
    const button = document.createElement('wb-notifications-button') as WbNotificationsButton;
    button.host = host;
    document.body.appendChild(button);
    return button;
}

describe('wb-notifications-button', () => {
    it('renders a bell with an unread badge capped at 99+', () => {
        const button = mount({
            items: [
                { id: 'a', title: 'Mention' },
                { id: 'b', title: 'Reply', unread: true },
            ],
        });
        const trigger = bell(button);
        expect(trigger.getAttribute('aria-label')).to.equal('Notifications (1 unread)');
        expect(trigger.getAttribute('aria-expanded')).to.equal('false');
        expect(trigger.querySelector('.bell-icon')).to.exist;
        expect(trigger.querySelector('.badge')?.textContent).to.equal('1');
        button.remove();
    });

    it('opens the inbox, shows unread entries, and marks all read', () => {
        let marked = 0;
        const button = mount({
            items: [
                { id: 'a', title: 'Mention', body: 'Alice mentioned you', unread: true, timestamp: Date.now() },
                { id: 'b', title: 'Follow' },
            ],
            onMarkAllRead: () => {
                marked += 1;
            },
        });
        bell(button).click();
        expect(bell(button).getAttribute('aria-expanded')).to.equal('true');
        const menu = panel(button);
        expect(menu).to.exist;
        expect(menu?.getAttribute('role')).to.equal('dialog');
        expect(menu?.getAttribute('aria-label')).to.equal('Notifications');
        const rows = menu?.querySelectorAll('.item') ?? [];
        expect(rows.length).to.equal(2);
        expect(rows[0]?.classList.contains('unread')).to.equal(true);
        expect(rows[0]?.textContent).to.contain('Unread: Mention');
        expect(rows[0]?.textContent).to.contain('Alice mentioned you');
        expect(rows[1]?.classList.contains('unread')).to.equal(false);
        menu?.querySelector<HTMLButtonElement>('.link-button')?.click();
        expect(marked).to.equal(1);

        button.host = {
            items: [{ id: 'c', title: 'Fresh mention', unread: true }],
            onMarkAllRead: () => {
                marked += 1;
            },
        };
        expect(panel(button)).to.exist;
        expect(bell(button).getAttribute('aria-expanded')).to.equal('true');
        expect(panel(button)?.querySelectorAll('.item').length).to.equal(1);
        expect(panel(button)?.querySelector('.item-title')?.textContent).to.equal('Unread: Fresh mention');
        button.remove();
    });

    it('opens an item, notifies the host, closes, and fires events', () => {
        let opened = '';
        let itemOpened = 0;
        let viewAll = 0;
        let eventItem = '';
        const button = mount({
            items: [
                {
                    id: 'a',
                    title: 'Mention',
                    unread: true,
                    onOpen: () => {
                        itemOpened += 1;
                    },
                },
            ],
            onOpenItem: (item) => {
                opened = item.id;
            },
            onViewAll: () => {
                viewAll += 1;
            },
            viewAllLabel: 'Open inbox',
        });
        button.addEventListener('open-item', (event) => {
            eventItem = (event as CustomEvent<{ id: string }>).detail.id;
        });
        bell(button).click();
        panel(button)?.querySelector<HTMLButtonElement>('button.item')?.click();
        expect(opened).to.equal('a');
        expect(itemOpened).to.equal(1);
        expect(eventItem).to.equal('a');
        expect(panel(button)).to.equal(null);
        expect(bell(button).getAttribute('aria-expanded')).to.equal('false');

        bell(button).click();
        const viewAllButton = panel(button)?.querySelector<HTMLButtonElement>('.view-all');
        expect(viewAllButton?.textContent).to.equal('Open inbox');
        viewAllButton?.click();
        expect(viewAll).to.equal(1);
        expect(panel(button)).to.equal(null);
        button.remove();
    });

    it('closes when the bell is clicked a second time', () => {
        const button = mount({ items: [{ id: 'a', title: 'Mention' }] });
        bell(button).click();
        expect(panel(button)).to.exist;
        bell(button).click();
        expect(panel(button)).to.equal(null);
        button.remove();
    });

    it('syncs state when the native popover is light-dismissed', () => {
        let closed = 0;
        const button = mount({ items: [{ id: 'a', title: 'Mention' }] });
        button.addEventListener('close', () => {
            closed += 1;
        });
        bell(button).click();
        const menu = panel(button);
        expect(menu).to.exist;
        menu?.hidePopover();
        expect(panel(button)).to.equal(null);
        expect(bell(button).getAttribute('aria-expanded')).to.equal('false');
        expect(closed).to.equal(1);

        // A host update after native dismiss must not resurrect the panel.
        button.host = { items: [{ id: 'b', title: 'Fresh' }] };
        expect(panel(button)).to.equal(null);
        expect(bell(button).getAttribute('aria-expanded')).to.equal('false');

        button.open = true;
        expect(panel(button)).to.exist;
        expect(bell(button).getAttribute('aria-expanded')).to.equal('true');
        button.remove();
    });

    it('renders loading, error, empty, and truncated states', () => {
        const button = mount({ loading: true });
        bell(button).click();
        expect(panel(button)?.querySelector('.state')?.textContent).to.contain('Loading');
        button.host = { error: 'Notifications are offline.' };
        expect(panel(button)?.querySelector('.state.error')?.getAttribute('role')).to.equal('alert');
        button.host = { emptyText: 'All clear.' };
        expect(panel(button)?.querySelector('.state')?.textContent).to.equal('All clear.');
        const many = Array.from({ length: MANY_ITEMS }, (_, index) => ({
            id: 'n' + index,
            title: 'Item ' + index,
        }));
        button.host = { items: many };
        expect(panel(button)?.querySelectorAll('.item').length).to.equal(EXPECTED_VISIBLE_ITEMS);
        expect(panel(button)?.querySelector('.truncated')?.textContent).to.equal(
            'Showing ' + EXPECTED_VISIBLE_ITEMS + ' of ' + MANY_ITEMS + ' notifications.',
        );
        button.remove();
    });
});
