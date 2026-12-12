import { VscElement } from '../element';
import type { ScrollChip, ScrollEmoji, ScrollItem } from '../types';
import { safeUrl } from '../util/url';
import styles from './media-text.css?inline';

const EMOJI_SHORTCODE_PATTERN = /:([\w+-]+):/g;
const PERCENT = 100;

export class ScrollMediaText extends VscElement {
    static override styles = styles;

    private _item!: ScrollItem;
    private expanded = false;

    get item(): ScrollItem {
        return this._item;
    }
    set item(next: ScrollItem) {
        const old = this._item;
        if (next !== old) this.expanded = false;
        this._item = next;
        this.invalidate('item', old);
    }

    private readonly onToggleWarning = (): void => {
        this.expanded = !this.expanded;
        this.invalidate('expanded', !this.expanded);
    };

    /** Body nodes with :shortcode: custom emoji substituted as images (alt = the shortcode). */
    private bodyNodes(item: ScrollItem): Node[] {
        const body = item.body ?? 'No body text.';
        const emojis = new Map<string, ScrollEmoji>();
        for (const emoji of item.emojis ?? []) emojis.set(emoji.shortcode, emoji);
        if (emojis.size === 0) return [document.createTextNode(body)];
        const nodes: Node[] = [];
        let lastIndex = 0;
        for (const match of body.matchAll(EMOJI_SHORTCODE_PATTERN)) {
            const shortcode = match[1] ?? '';
            const emoji = emojis.get(shortcode);
            if (!emoji) continue;
            const start = match.index;
            if (start > lastIndex) nodes.push(document.createTextNode(body.slice(lastIndex, start)));
            const url = safeUrl(emoji.url);
            if (url) {
                const img = document.createElement('img');
                img.className = 'emoji-img';
                img.src = url;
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

    private renderWarning(item: ScrollItem): HTMLElement | null {
        if (!item.warning) return null;
        const wrap = document.createElement('div');
        wrap.className = 'text-warning';
        const label = document.createElement('span');
        label.className = 'warning-label';
        label.textContent = item.warning;
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'warning-toggle';
        toggle.textContent = this.expanded ? 'Show less' : 'Show more';
        toggle.setAttribute('aria-expanded', String(this.expanded));
        toggle.addEventListener('click', this.onToggleWarning);
        wrap.append(label, toggle);
        return wrap;
    }

    private renderPoll(item: ScrollItem): HTMLElement | null {
        const poll = item.poll;
        if (!poll || poll.options.length === 0) return null;
        const total = poll.options.reduce((sum, option) => sum + option.votes, 0);
        const wrap = document.createElement('div');
        wrap.className = 'text-poll';
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', 'Poll results');
        poll.options.forEach((option, index) => {
            const row = document.createElement('div');
            row.className = 'poll-option';
            const voted = poll.votedIndices.includes(index);
            const label = document.createElement('span');
            label.className = 'poll-label';
            label.textContent = voted ? `✓ ${option.title}` : option.title;
            const percent = total > 0 ? Math.round((option.votes / total) * PERCENT) : 0;
            const value = document.createElement('span');
            value.className = 'poll-value';
            value.textContent = `${percent}%`;
            const bar = document.createElement('div');
            bar.className = 'poll-bar';
            const fill = document.createElement('div');
            fill.className = voted ? 'poll-fill voted' : 'poll-fill';
            fill.style.width = `${percent}%`;
            bar.appendChild(fill);
            row.append(label, value, bar);
            wrap.appendChild(row);
        });
        const totalLine = document.createElement('p');
        totalLine.className = 'poll-total';
        totalLine.textContent = `${total} votes`;
        wrap.appendChild(totalLine);
        return wrap;
    }

    private renderChips(item: ScrollItem): HTMLElement | null {
        const chips = item.chips ?? [];
        if (chips.length === 0) return null;
        const wrap = document.createElement('div');
        wrap.className = 'text-chips';
        for (const chip of chips) wrap.appendChild(this.renderChip(chip));
        return wrap;
    }

    private renderChip(chip: ScrollChip): Node {
        const url = safeUrl(chip.url);
        if (!url) {
            const span = document.createElement('span');
            span.className = 'text-chip';
            span.textContent = chip.label;
            return span;
        }
        const anchor = document.createElement('a');
        anchor.className = 'text-chip';
        anchor.href = url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = chip.label;
        return anchor;
    }

    protected override render(): void {
        const item = this._item;
        if (!item) return;

        const title = document.createElement('h2');
        title.className = 'text-title';
        title.textContent = item.title;

        const stage = document.createElement('div');
        stage.className = 'text-stage';
        stage.appendChild(title);

        const warning = this.renderWarning(item);
        if (warning) stage.appendChild(warning);

        const bodyHidden = Boolean(item.warning) && !this.expanded;
        if (!bodyHidden) {
            const body = document.createElement('p');
            body.className = item.body ? 'text-body' : 'text-body empty';
            body.append(...this.bodyNodes(item));
            stage.appendChild(body);
        }

        const poll = this.renderPoll(item);
        if (poll && !bodyHidden) stage.appendChild(poll);

        const chips = this.renderChips(item);
        if (chips) stage.appendChild(chips);

        this.setContent(stage);
    }
}

customElements.define('vsc-media-text', ScrollMediaText);

declare global {
    interface HTMLElementTagNameMap {
        'vsc-media-text': ScrollMediaText;
    }
}
