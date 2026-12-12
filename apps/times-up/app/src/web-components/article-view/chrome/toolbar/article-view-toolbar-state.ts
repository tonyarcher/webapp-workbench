import { loadFeedReaderMode } from '../../../../services/reading/reader-mode';
import { isSnapshotArticle } from '../../../../services/syncing/saved-queue';
import type { SnoozeWindow } from '../../../../services/reading/snooze';
import { PopoverMenu } from '../../../menu-popover';
import type { Article } from '../../../../packages/core/types';
import { actionIcon } from '../article-view-icons';
import { el, iconButton } from '../article-view-dom';
import type { ArticleViewToolbarHost } from './article-view-toolbar-host';

export function buildStateButtons(host: ArticleViewToolbarHost, a: Article): Node[] {
    const group = el('div', 'toolbar-group');
    group.setAttribute('aria-label', 'Article state');

    group.appendChild(
        iconButton(actionIcon(a.starred ? 'starred' : 'star'), {
            ...(a.starred ? { className: 'active star-action' } : { className: 'star-action' }),
            label: a.starred ? 'Unstar' : 'Star',
            title: a.starred ? 'Unstar' : 'Star',
            pressed: a.starred,
            disabled: host.deranked,
            onClick: () => void host.onStar(),
        }),
    );
    group.appendChild(
        iconButton(actionIcon(host.deranked ? 'deranked' : 'derank'), {
            ...(host.deranked ? { className: 'active' } : {}),
            label: 'Not interesting',
            title: host.deranked ? 'Marked not interesting' : 'Not interesting',
            pressed: host.deranked,
            onClick: () => host.onDerank(),
        }),
    );
    group.appendChild(
        iconButton(actionIcon(a.read ? 'read' : 'unread'), {
            label: a.read ? 'Keep unread' : 'Mark read',
            title: a.read ? 'Keep unread' : 'Mark read',
            onClick: () => void host.onToggleRead(),
        }),
    );
    group.appendChild(
        iconButton(actionIcon(host.savedForLater ? 'saved' : 'save'), {
            ...(host.savedForLater ? { className: 'active' } : {}),
            label: host.savedForLater ? 'Saved for later' : 'Save for later',
            title: host.savedForLater ? 'Saved for later' : 'Save for later',
            pressed: host.savedForLater,
            onClick: () => void host.onToggleSaved(),
        }),
    );
    const folders = el('button', 'btn toolbar-folders', 'Folders');
    folders.title = 'Manage feed folders';
    folders.setAttribute('aria-label', 'Manage feed folders');
    folders.addEventListener('click', (e) => host.onManageFolders(PopoverMenu.anchorFromEvent(e as MouseEvent)));
    group.appendChild(folders);
    group.appendChild(
        iconButton(actionIcon('more'), {
            label: 'More actions',
            title: 'More actions',
            onClick: () => {
                host.overflowOpen = !host.overflowOpen;
                host.paint();
            },
        }),
    );

    if (host.overflowOpen) {
        const backdrop = el('div', 'overflow-backdrop');
        backdrop.addEventListener('click', () => {
            host.overflowOpen = false;
            host.paint();
        });
        group.appendChild(backdrop);

        const menu = el('div', 'overflow-menu');
        const speed = el('button', 'btn', '⚡ Speed read');
        speed.addEventListener('click', () => {
            host.speedReadOpen = true;
            host.overflowOpen = false;
            host.paint();
        });
        menu.appendChild(speed);
        const focus = el('button', 'btn', host.focusMode.enabled ? 'Disable focus mode' : 'Enable focus mode');
        focus.setAttribute('aria-pressed', String(host.focusMode.enabled));
        focus.addEventListener('click', () => {
            host.focusMode.toggle();
            host.overflowOpen = false;
            host.paint();
        });
        menu.appendChild(focus);
        if (!isSnapshotArticle(a)) {
            const similarFeeds = el('button', 'btn', '🧭 Similar feeds');
            similarFeeds.addEventListener('click', () => {
                host.openSimilarFeeds();
                host.overflowOpen = false;
                host.paint();
            });
            menu.appendChild(similarFeeds);
        }
        const similar = el('button', 'btn', '🔗 More like this');
        similar.addEventListener('click', () => host.openSimilar());
        menu.appendChild(similar);
        const board = el('button', 'btn', '📋 Add to board');
        board.addEventListener('click', () => {
            void host.openBoardPicker();
            host.overflowOpen = false;
            host.paint();
        });
        menu.appendChild(board);
        const listen = el('button', 'btn', '🎧 Listen');
        listen.addEventListener('click', () => {
            host.enqueueListen();
            host.overflowOpen = false;
            host.paint();
        });
        menu.appendChild(listen);
        const snoozeLabel = el('div', 'overflow-label', 'Snooze');
        menu.appendChild(snoozeLabel);
        for (const [when, label] of [
            ['tonight', 'Until tonight'],
            ['tomorrow', 'Until tomorrow'],
            ['weekend', 'Until the weekend'],
        ] as Array<[SnoozeWindow, string]>) {
            const snooze = el('button', 'btn', label);
            snooze.addEventListener('click', () => {
                host.onSnooze(when);
                host.overflowOpen = false;
                host.paint();
            });
            menu.appendChild(snooze);
        }
        if (!isSnapshotArticle(a)) {
            const readerMode = el(
                'button',
                'btn',
                loadFeedReaderMode(a.feedId) ? 'Clear reader mode for this feed' : 'Use reader mode for this feed',
            );
            readerMode.addEventListener('click', () => {
                host.onReaderModeForFeed();
                host.overflowOpen = false;
                host.paint();
            });
            menu.appendChild(readerMode);
        }
        group.appendChild(menu);
    }
    return [group];
}
