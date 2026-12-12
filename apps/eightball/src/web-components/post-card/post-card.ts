import { VanillaElement, append, element as make } from '../vanilla-element';
import { compactNumber, timeAgo } from '../../services/format';
import { safeUrl } from '../../services/url';
import { displayTitle, primaryMediaUrl } from '../../services/canonical/canonical-item';
import { navigate } from '../../router';
import type { CanonicalItem } from '../../types';
import styles from './post-card.css?inline';

// generated: static icon markup shipped with the app; no user data.
const UP_ICON = `<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M6 2 11 10H1Z" fill="currentColor"/></svg>`;
const DOWN_ICON = `<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M6 10 11 2H1Z" fill="currentColor"/></svg>`;
const COMMENT_ICON = `<svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true"><path d="M7 1C3.7 1 1 3.2 1 6c0 1.6.8 3 2.1 4-.2 1-.8 2.4-1.6 3.2-.2.2.1.6.4.5 1.5-.5 2.5-1.2 3.1-2C6 12 6.5 12 7 12c3.3 0 6-2.2 6-5S10.3 1 7 1Z" fill="currentColor"/></svg>`;

export class PostCard extends VanillaElement {
    static override styles = { cssText: styles };

    private _post!: CanonicalItem;

    get post(): CanonicalItem {
        return this._post;
    }
    set post(next: CanonicalItem) {
        if (this._post === next) return;
        const old = this._post;
        this._post = next;
        this.requestUpdate('post', old);
    }

    private readonly onCommunityClick = (): void => {
        const communityId = this._post.extras['communityId'];
        if (typeof communityId === 'number') navigate({ kind: 'community', communityId });
    };

    private stat(icon: string, value: number, className = ''): HTMLElement {
        const stat = make('span', 'stat');
        const wrap = make('span', `stat-icon ${className}`.trim());
        wrap.innerHTML = icon;
        append(stat, wrap, document.createTextNode(String(compactNumber(value))));
        return stat;
    }

    override render(): void {
        const post = this._post;
        const card = make('article', 'post-card');
        const score = make('div', 'score-column');
        const scoreValue =
            post.software === 'mastodon'
                ? (post.counts.favourites ?? 0) + (post.counts.boosts ?? 0)
                : typeof post.extras['score'] === 'number'
                  ? post.extras['score']
                  : (post.counts.upvotes ?? 0) - (post.counts.downvotes ?? 0);
        append(score, make('span', 'score-value', compactNumber(scoreValue)), make('span', 'score-label', 'score'));

        const body = make('div', 'card-body');
        const meta = make('span', 'card-meta');
        const communityId = post.extras['communityId'];
        const groupLabel = post.group?.title ?? post.instanceHost;
        if (typeof communityId === 'number') {
            const community = make('button', 'link-button', groupLabel);
            community.addEventListener('click', this.onCommunityClick);
            append(meta, community);
        } else {
            append(meta, make('span', null, groupLabel));
        }
        append(
            meta,
            make('span', 'meta-sep', '•'),
            make('span', null, post.author.displayName ?? post.author.name),
            make('span', 'meta-sep', '•'),
            make('span', null, timeAgo(post.publishedAt)),
        );
        if (post.extras['pinnedLocal'] === true || post.extras['pinnedCommunity'] === true) {
            append(meta, make('span', 'badge pinned', 'Pinned'));
        }
        if (post.sensitive) append(meta, make('span', 'badge nsfw', 'NSFW'));

        const postUrl = safeUrl(primaryMediaUrl(post));
        const titleText = displayTitle(post);
        const title = postUrl ? make('a', 'card-title', titleText) : make('span', 'card-title', titleText);
        if (postUrl) {
            title.setAttribute('href', postUrl);
            title.setAttribute('target', '_blank');
            title.setAttribute('rel', 'noopener noreferrer');
        }
        append(body, meta, title);
        if (post.bodyText) append(body, make('p', 'card-text', post.bodyText));
        const thumbnailRaw = post.extras['thumbnailUrl'];
        const imageRef = post.media.find((ref) => ref.kind === 'image');
        const thumbnail = safeUrl(typeof thumbnailRaw === 'string' ? thumbnailRaw : (imageRef?.url ?? null));
        if (thumbnail) {
            const img = make('img', 'card-thumb');
            img.src = thumbnail;
            img.alt = '';
            img.loading = 'lazy';
            img.referrerPolicy = 'no-referrer';
            body.appendChild(img);
        }
        const actions = make('span', 'card-actions');
        append(actions, this.stat(UP_ICON, post.counts.upvotes ?? post.counts.favourites ?? 0, 'up'));
        if (post.counts.downvotes !== null) {
            append(actions, this.stat(DOWN_ICON, post.counts.downvotes, 'down'));
        }
        append(actions, this.stat(COMMENT_ICON, post.counts.replies ?? 0));
        body.appendChild(actions);

        append(card, score, body);
        this.setContent(card);
    }
}

customElements.define('eb-post-card', PostCard);

declare global {
    interface HTMLElementTagNameMap {
        'eb-post-card': PostCard;
    }
}
