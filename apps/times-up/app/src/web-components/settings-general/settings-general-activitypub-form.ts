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
