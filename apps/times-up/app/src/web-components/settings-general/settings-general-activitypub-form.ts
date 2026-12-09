import { button, el, statusLine } from './settings-general-dom';
import type { SettingsGeneralSectionsHost } from './settings-general-sections';

export function activityPubForm(host: SettingsGeneralSectionsHost): HTMLElement {
    const row = el('div', 'activitypub-form');
    const handle = el('input');
    handle.type = 'text';
    handle.placeholder = '@user@instance';
    handle.setAttribute('data-ap-handle', '');
    handle.setAttribute('aria-label', 'Mastodon or ActivityPub handle');
    const resolve = button('btn', 'Resolve', () => void host.resolveActivityPub());
    resolve.disabled = host.apBusy;
    row.append(handle, resolve);
    if (host.apActor) {
        const follow = button('btn primary', 'Follow', () => void host.followActivityPub());
        follow.disabled = host.apBusy;
        row.appendChild(follow);
    }
    if (host.apStatus) row.append(statusLine(host.apStatus, host.apStatusError));
    return row;
}

export function atprotocolForm(host: SettingsGeneralSectionsHost): HTMLElement {
    const row = el('div', 'atprotocol-form');
    const handle = el('input');
    handle.type = 'text';
    handle.placeholder = '@alice.bsky.social';
    handle.setAttribute('data-atp-handle', '');
    handle.setAttribute('aria-label', 'Bluesky (AT Protocol) handle');
    const resolve = button('btn', 'Resolve', () => void host.resolveAtprotocol());
    resolve.disabled = host.atpBusy;
    row.append(handle, resolve);
    if (host.atpActor) {
        const follow = button('btn primary', 'Follow', () => void host.followAtprotocol());
        follow.disabled = host.atpBusy;
        row.appendChild(follow);
    }
    if (host.atpStatus) row.append(statusLine(host.atpStatus, host.atpStatusError));
    return row;
}

export function youtubeForm(host: SettingsGeneralSectionsHost): HTMLElement {
    const row = el('div', 'youtube-form');
    const input = el('input');
    input.type = 'text';
    input.placeholder = '@alicefilms or channel/playlist URL';
    input.setAttribute('data-yt-handle', '');
    input.setAttribute('aria-label', 'YouTube handle, channel ID, or playlist URL');
    const resolve = button('btn', 'Resolve', () => void host.resolveYoutube());
    resolve.disabled = host.ytBusy;
    row.append(input, resolve);
    if (host.ytSource) {
        const follow = button('btn primary', 'Follow', () => void host.followYoutube());
        follow.disabled = host.ytBusy;
        row.appendChild(follow);
    }
    if (host.ytStatus) row.append(statusLine(host.ytStatus, host.ytStatusError));
    return row;
}
