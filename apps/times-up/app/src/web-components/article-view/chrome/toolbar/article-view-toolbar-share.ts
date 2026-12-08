import { noteOriginal, noteShare } from '../../../../packages/data/mutations';
import { canNativeShare, mailtoShareUrl, shareUrl, type ShareTarget } from '../../../../services/export/share';
import { loadMastodonHost, loadShareTargets } from '../../../../services/export/share-settings';
import type { Article } from '../../../../packages/core/types';
import { actionIcon, shareIcon } from '../article-view-icons';
import { copyLinkForInstagram, copyMarkdownCitation, copyQuoteCard, copyTitleLink } from '../article-view-copy';
import { el, iconButton } from '../article-view-dom';
import type { ArticleViewToolbarHost } from './article-view-toolbar-host';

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
