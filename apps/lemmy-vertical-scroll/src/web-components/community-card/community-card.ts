import { VanillaElement, append, element as make } from '../vanilla-element';
import { compactNumber } from '../../services/format';
import { safeUrl } from '../../services/url';
import { navigate } from '../../router';
import type { LemmyCommunity } from '../../types';
import styles from './community-card.css?inline';

export class CommunityCard extends VanillaElement {
    static override styles = { cssText: styles };

    private _community!: LemmyCommunity;

    get community(): LemmyCommunity {
        return this._community;
    }
    set community(next: LemmyCommunity) {
        if (this._community === next) return;
        const old = this._community;
        this._community = next;
        this.requestUpdate('community', old);
    }

    private readonly open = (): void => {
        navigate({ kind: 'community', communityId: this._community.id });
    };

    override render(): void {
        const community = this._community;
        const button = make('button', 'community-card');
        button.addEventListener('click', this.open);

        const iconWrap = make('div', 'community-icon');
        iconWrap.setAttribute('aria-hidden', 'true');
        const icon = safeUrl(community.icon);
        if (icon) {
            const img = make('img');
            img.src = icon;
            img.alt = '';
            img.loading = 'lazy';
            img.referrerPolicy = 'no-referrer';
            iconWrap.appendChild(img);
        } else {
            iconWrap.appendChild(make('span', 'icon-fallback', community.name.charAt(0).toUpperCase()));
        }

        const info = make('div', 'community-info');
        append(
            info,
            make('span', 'community-title', community.title),
            make('span', 'community-name', `!${community.name}${community.local ? ' · local' : ''}`),
        );
        if (community.description) append(info, make('p', 'community-description', community.description));

        const stats = make('span', 'community-stats');
        append(
            stats,
            make('span', 'stat', `${compactNumber(community.subscribers)} subscribers`),
            make('span', 'stat', `${compactNumber(community.posts)} posts`),
            make('span', 'stat', `${compactNumber(community.comments)} comments`),
        );
        info.appendChild(stats);

        append(button, iconWrap, info);
        this.setContent(button);
    }
}

customElements.define('lvs-community-card', CommunityCard);

declare global {
    interface HTMLElementTagNameMap {
        'lvs-community-card': CommunityCard;
    }
}
