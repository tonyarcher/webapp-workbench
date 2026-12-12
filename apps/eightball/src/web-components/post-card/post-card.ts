import { VanillaElement, append, element as make } from '../vanilla-element';
import { compactNumber, timeAgo } from '../../services/format';
import { safeUrl } from '../../services/url';
import { displayTitle, primaryMediaUrl } from '../../services/canonical/canonical-item';
import { chipsOf, emojisOf, pollOf, statusMetaSuffix } from '../../services/scroll-item';
import { navigate } from '../../router';
import type { CanonicalItem } from '../../types';
import styles from './post-card.css?inline';

// generated: static icon markup shipped with the app; no user data.
const UP_ICON = `<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M6 2 11 10H1Z" fill="currentColor"/></svg>`;
const DOWN_ICON = `<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M6 10 11 2H1Z" fill="currentColor"/></svg>`;
const COMMENT_ICON = `<svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true"><path d="M7 1C3.7 1 1 3.2 1 6c0 1.6.8 3 2.1 4-.2 1-.8 2.4-1.6 3.2-.2.2.1.6.4.5 1.5-.5 2.5-1.2 3.1-2C6 12 6.5 12 7 12c3.3 0 6-2.2 6-5S10.3 1 7 1Z" fill="currentColor"/></svg>`;

const EMOJI_SHORTCODE_PATTERN = /:([\w+-]+):/g;
const PERCENT = 100;

export class PostCard extends VanillaElement {
    static override styles = { cssText: styles };

    private _post!: CanonicalItem;
    private expanded = false;
    private thumbRevealed = false;

    get post(): CanonicalItem {
        return this._post;
    }
    set post(next: CanonicalItem) {
        if (this._post === next) return;
        const old = this._post;
        this._post = next;
        this.expanded = false;
        this.thumbRevealed = false;
        this.requestUpdate('post', old);
    }

    private readonly onCommunityClick = (): void => {
        const communityId = this._post.extras['communityId'];
        if (typeof communityId === 'number') navigate({ kind: 'community', communityId });
    };

    private readonly onToggleWarning = (): void => {
        this.expanded = !this.expanded;
        this.requestUpdate('expanded', !this.expanded);
    };

    private readonly onRevealThumb = (): void => {
        this.thumbRevealed = true;
        this.requestUpdate('thumbRevealed', false);
    };

    private stat(icon: string, value: number, className = ''): HTMLElement {
        const stat = make('span', 'stat');
        const wrap = make('span', `stat-icon ${className}`.trim());
        wrap.innerHTML = icon;
        append(stat, wrap, document.createTextNode(String(compactNumber(value))));
        return stat;
    }

    /** Body nodes with :shortcode: custom emoji substituted as images (alt = the shortcode). */
    private bodyNodes(post: CanonicalItem): Node[] {
        const body = post.bodyText ?? '';
        const emojis = new Map(emojisOf(post).map((emoji) => [emoji.shortcode, emoji.url]));
        if (emojis.size === 0) return [document.createTextNode(body)];
        const nodes: Node[] = [];
        let lastIndex = 0;
        for (const match of body.matchAll(EMOJI_SHORTCODE_PATTERN)) {
            const shortcode = match[1] ?? '';
            const url = emojis.get(shortcode);
            if (!url) continue;
            const start = match.index;
            if (start > lastIndex) nodes.push(document.createTextNode(body.slice(lastIndex, start)));
            const safe = safeUrl(url);
            if (safe) {
                const img = make('img', 'emoji-img');
                img.src = safe;
                img.alt = `:${shortcode}:`;
                img.loading = 'lazy';
                nodes.push(img);
            } else {
                nodes.push(document.createTextNode(match[0]));
            }
            lastIndex = start + match[0].length;
        }
        if (lastIndex < body.length) nodes.push(document.createTextNode(body.slice(lastIndex)));
        return nodes;
    }

    private renderWarning(post: CanonicalItem): HTMLElement | null {
        if (!post.contentWarning) return null;
        const row = make('div', 'warning-row');
        const toggle = make('button', 'warning-toggle', this.expanded ? 'Show less' : 'Show more');
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', String(this.expanded));
        toggle.addEventListener('click', this.onToggleWarning);
        append(row, make('span', 'warning-label', post.contentWarning), toggle);
        return row;
    }

    private renderThumbnail(post: CanonicalItem): HTMLElement | null {
        const thumbnailRaw = post.extras['thumbnailUrl'];
        const imageRef = post.media.find((ref) => ref.kind === 'image');
        const thumbnail = safeUrl(typeof thumbnailRaw === 'string' ? thumbnailRaw : (imageRef?.url ?? null));
        if (!thumbnail) return null;
        const img = make('img', post.sensitive && !this.thumbRevealed ? 'card-thumb sensitive-blur' : 'card-thumb');
        img.src = thumbnail;
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        if (post.sensitive && !this.thumbRevealed) {
            const button = make('button', 'thumb-button');
            button.type = 'button';
            button.setAttribute('aria-label', 'Show sensitive media');
            button.addEventListener('click', this.onRevealThumb);
            button.appendChild(img);
            return button;
        }
        return img;
    }

    private renderPoll(post: CanonicalItem): HTMLElement | null {
        const poll = pollOf(post);
        if (!poll || poll.options.length === 0) return null;
        const total = poll.options.reduce((sum, option) => sum + option.votes, 0);
        const wrap = make('div', 'card-poll');
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', 'Poll results');
        poll.options.forEach((option, index) => {
            const voted = poll.votedIndices.includes(index);
            const percent = total > 0 ? Math.round((option.votes / total) * PERCENT) : 0;
            const row = make('div', 'poll-option');
            append(row, make('span', 'poll-label', voted ? `✓ ${option.title}` : option.title));
            append(row, make('span', 'poll-value', `${percent}%`));
            const bar = make('div', 'poll-bar');
            const fill = make('div', voted ? 'poll-fill voted' : 'poll-fill');
            fill.style.width = `${percent}%`;
            bar.appendChild(fill);
            row.appendChild(bar);
            wrap.appendChild(row);
        });
        append(wrap, make('p', 'poll-total', `${total} votes`));
        return wrap;
    }

    private renderChips(post: CanonicalItem): HTMLElement | null {
        const chips = chipsOf(post);
        if (chips.length === 0) return null;
        const row = make('div', 'chips-row');
        for (const chip of chips) {
            const url = safeUrl(chip.url);
            if (!url) {
                row.appendChild(make('span', 'chip', chip.label));
                continue;
            }
            const anchor = make('a', 'chip', chip.label);
            anchor.href = url;
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
            row.appendChild(anchor);
        }
        return row;
    }

    private hasThumbnail(post: CanonicalItem): boolean {
        const thumbnailRaw = post.extras['thumbnailUrl'];
        const imageRef = post.media.find((ref) => ref.kind === 'image');
        return safeUrl(typeof thumbnailRaw === 'string' ? thumbnailRaw : (imageRef?.url ?? null)) !== null;
    }

    private renderLinkCard(post: CanonicalItem): HTMLElement | null {
        const card = post.extras['card'];
        if (typeof card !== 'object' || card === null) return null;
        const record = card as Record<string, unknown>;
        const url = safeUrl(typeof record['url'] === 'string' ? record['url'] : null);
        if (!url) return null;
        const anchor = make('a', 'link-card');
        anchor.href = url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        const image = safeUrl(typeof record['image'] === 'string' ? record['image'] : null);
        if (image) {
            // Blur only when the thumbnail reveal control exists to undo it;
            // a permanently blurred preview with no reveal path is a dead end.
            const blurLinkImage = post.sensitive && !this.thumbRevealed && this.hasThumbnail(post);
            const img = make('img', blurLinkImage ? 'link-card-img sensitive-blur' : 'link-card-img');
            img.src = image;
            img.alt = '';
            img.loading = 'lazy';
            img.referrerPolicy = 'no-referrer';
            anchor.appendChild(img);
        }
        const text = make('span', 'link-card-text');
        const title = typeof record['title'] === 'string' ? record['title'] : url;
        append(text, make('span', 'link-card-title', title));
        const description = typeof record['description'] === 'string' ? record['description'] : null;
        if (description) append(text, make('span', 'link-card-desc', description));
        anchor.appendChild(text);
        return anchor;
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
        const suffix = statusMetaSuffix(post);
        if (suffix) append(meta, make('span', null, suffix));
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

        const collapsed = Boolean(post.contentWarning) && !this.expanded;
        const warning = this.renderWarning(post);
        if (warning) body.appendChild(warning);
        if (!collapsed) {
            if (post.bodyText) {
                const text = make('p', 'card-text');
                text.append(...this.bodyNodes(post));
                body.appendChild(text);
            }
            const thumb = this.renderThumbnail(post);
            if (thumb) body.appendChild(thumb);
            const poll = this.renderPoll(post);
            if (poll) body.appendChild(poll);
            const linkCard = this.renderLinkCard(post);
            if (linkCard) body.appendChild(linkCard);
            const chips = this.renderChips(post);
            if (chips) body.appendChild(chips);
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
