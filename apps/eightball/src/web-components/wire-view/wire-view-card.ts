import { condenseItem } from '../../services/canonical/wire';
import { compactNumber, timeAgo } from '../../services/format';
import { chipsOf, pollOf } from '../../services/scroll-item';
import { safeUrl } from '../../services/url';
import type { CanonicalItem } from '../../types';
import { append, element as make } from '../vanilla-element';

const PERCENT = 100;

export interface WireCardHost {
    expandedId: string | null;
    onToggleExpand: (item: CanonicalItem) => void;
    onOpenSignal?: (item: CanonicalItem) => void;
}

function pickReasons(item: CanonicalItem): string[] {
    const raw = item.extras['pickReasons'];
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    for (const entry of raw) {
        if (typeof entry !== 'object' || entry === null) continue;
        const code = (entry as Record<string, unknown>)['code'];
        const value = (entry as Record<string, unknown>)['value'];
        if (code === 'recent') out.push('Recent');
        else if (code === 'term' && typeof value === 'string' && value) out.push(value);
    }
    return out;
}

export function handleLabel(item: CanonicalItem): string {
    if (item.software === 'mastodon') return '@' + (item.author.address || item.author.name);
    if (item.software === 'unknown') return '@' + item.instanceHost;
    return '@' + item.author.name + '@' + item.instanceHost;
}

export function avatarFor(item: CanonicalItem): HTMLElement {
    const url = safeUrl(item.author.avatarUrl);
    if (url) {
        const img = make('img', 'wire-avatar');
        img.src = url;
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        return img;
    }
    const initial = (item.author.displayName ?? item.author.name).slice(0, 1).toUpperCase();
    return make('span', 'wire-avatar wire-avatar-initial', initial);
}

export function sourceDecal(item: CanonicalItem): string {
    if (item.extras['source'] === 'times-up') return 'Times Up';
    if (item.software === 'mastodon') return 'Mastodon';
    if (item.software === 'lemmy') return 'Lemmy';
    if (item.software === 'piefed') return 'PieFed';
    return 'Fedi';
}

export function renderExpanded(host: WireCardHost, item: CanonicalItem): HTMLElement {
    const wrap = make('div', 'wire-expanded');
    const body = item.bodyText?.trim() ?? '';
    if (body) {
        append(wrap, make('p', 'wire-full-body', body));
    } else {
        const meta = [item.author.displayName ?? item.author.name, timeAgo(item.publishedAt)]
            .filter(Boolean)
            .join(' · ');
        append(wrap, make('p', 'wire-full-body', meta));
    }
    for (const ref of item.media) {
        if (ref.kind !== 'image') continue;
        const url = safeUrl(ref.url);
        if (!url) continue;
        const img = make('img', 'wire-full-media');
        img.src = url;
        img.alt = ref.altText ?? '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        wrap.appendChild(img);
    }
    const poll = pollOf(item);
    if (poll) {
        const pollEl = make('div', 'wire-poll');
        const total = poll.options.reduce((sum, option) => sum + option.votes, 0);
        for (const option of poll.options) {
            const row = make('div', 'wire-poll-row');
            const pct = total > 0 ? Math.round((option.votes / total) * PERCENT) : 0;
            append(row, make('span', 'wire-poll-label', option.title), make('span', 'wire-poll-pct', pct + '%'));
            pollEl.appendChild(row);
        }
        append(pollEl, make('p', 'wire-poll-total', total + ' votes'));
        wrap.appendChild(pollEl);
    }
    const chips = chipsOf(item);
    if (chips.length > 0) {
        const row = make('div', 'wire-chips');
        for (const chip of chips) {
            const url = safeUrl(chip.url);
            if (!url) {
                row.appendChild(make('span', 'wire-chip', chip.label));
                continue;
            }
            const anchor = make('a', 'wire-chip', chip.label);
            anchor.href = url;
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
            row.appendChild(anchor);
        }
        wrap.appendChild(row);
    }
    const original = safeUrl(item.canonicalUrl);
    if (original) {
        const anchor = make('a', 'wire-original', 'Open original');
        anchor.href = original;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.addEventListener('click', () => host.onOpenSignal?.(item));
        wrap.appendChild(anchor);
    }
    return wrap;
}

export function renderCard(host: WireCardHost, item: CanonicalItem): HTMLElement {
    const card = make('article', 'wire-card');
    const head = make('div', 'wire-card-head');
    const who = make('div', 'wire-who');
    append(
        who,
        make('span', 'wire-name', item.author.displayName ?? item.author.name),
        make('span', 'wire-handle', handleLabel(item)),
        make('span', 'wire-time', timeAgo(item.publishedAt)),
    );
    const decal = make('span', 'wire-decal', sourceDecal(item));
    decal.title = 'Source: ' + sourceDecal(item) + ' · ' + item.instanceHost;
    head.append(avatarFor(item), who, decal);
    const articleUrl = safeUrl(item.linkUrl ?? item.canonicalUrl);
    const condensed = condenseItem(item);
    const text = articleUrl
        ? (() => {
              const link = make('a', 'wire-text wire-text-link', condensed);
              link.href = articleUrl;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
              return link;
          })()
        : make('p', 'wire-text', condensed);
    const excerpt = item.bodyText?.replace(/\s+/g, ' ').trim() ?? '';
    const showExcerpt = excerpt.length > 0 && excerpt !== condensed;
    const foot = make('div', 'wire-card-foot');
    const stats =
        compactNumber(item.counts.upvotes ?? item.counts.favourites ?? 0) +
        ' · ' +
        compactNumber(item.counts.replies ?? 0) +
        ' comments';
    if (item.extras['source'] === 'times-up') {
        foot.appendChild(make('span', 'wire-source', 'Times Up'));
    }
    append(foot, make('span', 'wire-stats', stats));
    if (articleUrl) {
        const articleLink = make('a', 'wire-article-link', 'Article');
        articleLink.href = articleUrl;
        articleLink.target = '_blank';
        articleLink.rel = 'noopener noreferrer';
        foot.appendChild(articleLink);
    }
    const expanded = host.expandedId === item.canonicalId;
    const toggle = make('button', 'wire-expand', expanded ? 'Show less' : 'Expand');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.addEventListener('click', () => {
        const wasExpanded = host.expandedId === item.canonicalId;
        host.onToggleExpand(item);
        if (!wasExpanded) host.onOpenSignal?.(item);
    });
    foot.appendChild(toggle);
    card.append(head, text);
    if (showExcerpt) card.appendChild(make('p', 'wire-excerpt', excerpt));
    const reasons = pickReasons(item);
    if (reasons.length > 0) {
        const row = make('div', 'wire-reasons');
        for (const reason of reasons) row.appendChild(make('span', 'wire-reason', reason));
        card.appendChild(row);
    }
    card.append(foot);
    if (expanded) card.appendChild(renderExpanded(host, item));
    return card;
}
