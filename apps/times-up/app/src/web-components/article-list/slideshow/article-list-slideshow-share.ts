import { noteShare } from '../../../packages/data/mutations';
import { copyMarkdownCitation, copyQuoteCard, copyTitleLink } from '../../article-view/chrome/article-view-copy';
import { canNativeShare, mailtoShareUrl, shareUrl } from '../../../services/export/share';
import { loadMastodonHost, loadShareTargets } from '../../../services/export/share-settings';
import type { Article } from '../../../packages/core/types';
import { el } from '../interaction/article-list-dom';

import { icon } from './article-list-slideshow-icons';

export function iconButton(label: string, glyph: SVGElement, onClick: EventListener): HTMLButtonElement {
    const button = el('button', 'btn icon-btn');
    button.setAttribute('aria-label', label);
    button.title = label;
    button.appendChild(glyph);
    button.addEventListener('click', onClick);
    return button;
}

export function shareButtons(a: Article, link: string): HTMLElement {
    const group = el('div', 'slideshow-share-group');
    const open = (target: 'facebook' | 'x' | 'mastodon') => (e: Event) => {
        e.stopPropagation();
        const href = shareUrl(target, link, a.title, loadMastodonHost());
        if (href) {
            noteShare(a.id, a.title);
            window.open(href, '_blank', 'noopener,noreferrer');
        }
    };
    const labels: Record<string, string> = {
        facebook: 'Share on Facebook',
        x: 'Share on X',
        mastodon: 'Share on Mastodon',
        instagram: 'Copy link for Instagram',
    };
    for (const target of loadShareTargets()) {
        const key = target as string;
        const label = labels[key];
        if (label === undefined) continue;
        if (target === 'instagram') {
            group.appendChild(
                iconButton(label, icon('instagram'), () => {
                    void (async () => {
                        try {
                            await navigator.clipboard.writeText(link);
                            noteShare(a.id, a.title);
                        } catch {
                            /* ignore */
                        }
                    })();
                }),
            );
        } else {
            group.appendChild(iconButton(label, icon(target), open(target)));
        }
    }
    if (canNativeShare()) {
        group.appendChild(
            iconButton('Share', icon('more'), () => {
                void (async () => {
                    try {
                        await navigator.share({ title: a.title, url: link });
                        noteShare(a.id, a.title);
                    } catch {
                        /* dismissed */
                    }
                })();
            }),
        );
    }
    group.appendChild(iconButton('Copy link', icon('copy'), () => void copyTitleLink(a, link)));
    group.appendChild(iconButton('Copy markdown citation', icon('markdown'), () => void copyMarkdownCitation(a, link)));
    group.appendChild(iconButton('Copy quote card', icon('quote'), () => void copyQuoteCard(a, link)));
    const mail = document.createElement('a');
    mail.className = 'btn icon-btn';
    mail.href = mailtoShareUrl(link, a.title);
    mail.setAttribute('aria-label', 'Email');
    mail.title = 'Email';
    mail.appendChild(icon('mail'));
    mail.addEventListener('click', () => noteShare(a.id, a.title));
    group.appendChild(mail);
    return group;
}
