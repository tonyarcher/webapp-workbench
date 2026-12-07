import { noteOriginal, noteShare } from '../../../packages/data/mutations';
import { canNativeShare, mailtoShareUrl, shareUrl, type ShareTarget } from '../../../services/export/share';
import { loadMastodonHost, loadShareTargets } from '../../../services/export/share-settings';
import { loadFeedReaderMode } from '../../../services/reading/reader-mode';
import { READING_DEPTHS, type ReadingDepth } from '../../../services/content/reading-depth';
import { isSnapshotArticle } from '../../../services/syncing/saved-queue';
import type { SnoozeWindow } from '../../../services/reading/snooze';
import type { ArticleFocus } from '../reading/article-view-focus';
import { anchorFromEvent, type MenuAnchor } from '../../menu-popover';
import type { Article } from '../../../packages/core/types';
import { actionIcon, shareIcon } from './article-view-icons';
import { copyLinkForInstagram, copyMarkdownCitation, copyQuoteCard, copyTitleLink } from './article-view-copy';
import { el, appendAll, iconButton } from './article-view-dom';

/**
 * State and handlers the toolbar builders read. The component passes itself
 * (`this as never`, matching the article-list render modules).
 */
export interface ArticleViewToolbarHost {
    deranked: boolean;
    savedForLater: boolean;
    overflowOpen: boolean;
    speedReadOpen: boolean;
    similarOpen: boolean;
    openSimilar(): void;
    emitClose: () => void;
    onStar(): Promise<void>;
    onDerank(): void;
    onToggleRead(): Promise<void>;
    onToggleSaved(): Promise<void>;
    openBoardPicker(): Promise<void>;
    enqueueListen(): void;
    nativeShare(a: Article, link: string): Promise<void>;
    onManageFolders(anchor: MenuAnchor): void;
    toggleFind(): void;
    onReaderModeForFeed(): void;
    onSnooze(when: SnoozeWindow): void;
    focusMode: ArticleFocus;
    readingDepth: ReadingDepth;
    onReadingDepthChange(depth: ReadingDepth): void;
    paint(): void;
}

export function buildToolbar(host: ArticleViewToolbarHost, a: Article, link: string | undefined): Node[] {
    const toolbar = el('div', 'toolbar');
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Article actions');

    const backGroup = el('div', 'toolbar-group');
    backGroup.appendChild(iconButton(actionIcon('back'), { label: 'Back', title: 'Back', onClick: host.emitClose }));
    toolbar.appendChild(backGroup);

    if (a.feedId !== 'saved') appendAll(toolbar, buildStateButtons(host, a));

    if (link) {
        const divider = el('span', 'toolbar-divider');
        divider.setAttribute('aria-hidden', 'true');
        toolbar.appendChild(divider);
        appendAll(toolbar, buildShareButtons(host, a, link));
    }

    toolbar.appendChild(el('div', 'spacer'));
    toolbar.appendChild(buildDepthControl(host));
    toolbar.appendChild(
        iconButton(actionIcon('search'), {
            label: 'Find in article',
            title: 'Find in article (Ctrl/Cmd+F)',
            onClick: () => host.toggleFind(),
        }),
    );
    if (link) toolbar.appendChild(buildOpenOriginal(a, link));
    return [toolbar];
}

const DEPTH_LABELS: Record<ReadingDepth, string> = { skim: 'Skim', standard: 'Standard', deep: 'Deep' };

function buildDepthControl(host: ArticleViewToolbarHost): HTMLElement {
    const group = el('div', 'depth-control');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', 'Reading depth');
    for (const depth of READING_DEPTHS) {
        const label = DEPTH_LABELS[depth];
        const button = el('button', host.readingDepth === depth ? 'depth-btn active' : 'depth-btn', label);
        button.type = 'button';
        button.setAttribute('role', 'radio');
        button.setAttribute('aria-checked', String(host.readingDepth === depth));
        button.dataset['depth'] = depth;
        button.tabIndex = host.readingDepth === depth ? 0 : -1;
        button.title = `Reading depth: ${label}`;
        button.addEventListener('click', () => host.onReadingDepthChange(depth));
        group.appendChild(button);
    }
    group.addEventListener('keydown', (event) => {
        const next = nextDepthOnKey(host.readingDepth, (event as KeyboardEvent).key);
        if (!next) return;
        event.preventDefault();
        host.onReadingDepthChange(next);
        const rootNode = group.getRootNode() as ShadowRoot;
        rootNode.querySelector<HTMLElement>(`[data-depth="${next}"]`)?.focus();
    });
    return group;
}

function nextDepthOnKey(current: ReadingDepth, key: string): ReadingDepth | null {
    const index = READING_DEPTHS.indexOf(current);
    if (key === 'ArrowRight' || key === 'ArrowDown') return READING_DEPTHS[(index + 1) % READING_DEPTHS.length] ?? null;
    if (key === 'ArrowLeft' || key === 'ArrowUp')
        return READING_DEPTHS[(index - 1 + READING_DEPTHS.length) % READING_DEPTHS.length] ?? null;
    if (key === 'Home') return READING_DEPTHS[0] ?? null;
    if (key === 'End') return READING_DEPTHS[READING_DEPTHS.length - 1] ?? null;
    return null;
}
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
    folders.addEventListener('click', (e) => host.onManageFolders(anchorFromEvent(e as MouseEvent)));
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

export function buildOpenOriginal(a: Article, link: string): HTMLElement {
    const anchor = el('a', 'btn icon-btn primary');
    anchor.href = link;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.setAttribute('aria-label', 'Open original');
    anchor.title = 'Open original';
    anchor.appendChild(actionIcon('external'));
    anchor.addEventListener('click', () => noteOriginal(a.id, a.title));
    return anchor;
}

/** Compact share/copy actions: icon-only buttons with accessible labels. */
export function buildShareButtons(host: ArticleViewToolbarHost, a: Article, link: string): Node[] {
    const group = el('div', 'toolbar-group toolbar-share');
    group.setAttribute('aria-label', 'Share and copy');
    const open = (target: 'facebook' | 'x' | 'mastodon') => (e: Event) => {
        e.stopPropagation();
        const href = shareUrl(target, link, a.title, loadMastodonHost());
        if (href) {
            noteShare(a.id, a.title);
            window.open(href, '_blank', 'noopener,noreferrer');
        }
    };
    const labels: Record<ShareTarget, string> = {
        facebook: 'Share on Facebook',
        x: 'Share on X',
        mastodon: 'Share on Mastodon',
        instagram: 'Copy link for Instagram',
    };
    const socialButton = (target: ShareTarget): HTMLButtonElement => {
        const handler: (e: Event) => void =
            target === 'instagram' ? () => void copyLinkForInstagram(link, a) : open(target);
        return iconButton(shareIcon(target), { label: labels[target], title: labels[target], onClick: handler });
    };
    for (const target of loadShareTargets()) group.appendChild(socialButton(target));
    if (canNativeShare()) {
        group.appendChild(
            iconButton(actionIcon('share'), {
                label: 'Share',
                title: 'Share',
                onClick: () => void host.nativeShare(a, link),
            }),
        );
    }
    group.appendChild(
        iconButton(actionIcon('copy'), {
            label: 'Copy link',
            title: 'Copy link',
            onClick: () => void copyTitleLink(a, link),
        }),
    );
    group.appendChild(
        iconButton(actionIcon('markdown'), {
            label: 'Copy markdown citation',
            title: 'Copy markdown citation',
            onClick: () => void copyMarkdownCitation(a, link),
        }),
    );
    group.appendChild(
        iconButton(actionIcon('quote'), {
            label: 'Copy quote card',
            title: 'Copy quote card',
            onClick: () => void copyQuoteCard(a, link),
        }),
    );
    const mail = el('a', 'btn icon-btn');
    mail.href = mailtoShareUrl(link, a.title);
    mail.setAttribute('aria-label', 'Email');
    mail.title = 'Email';
    mail.appendChild(actionIcon('mail'));
    mail.addEventListener('click', () => noteShare(a.id, a.title));
    group.appendChild(mail);
    return [group];
}
