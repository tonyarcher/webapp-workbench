import type { ShareTarget } from '../../../services/export/share';
import { ALL_SHARE_TARGETS } from '../../../services/export/share-settings';
import { button, checkboxField, el, hint, setFocusKey, statusLine } from '../settings-general-dom';
import type { SettingsGeneralSectionsHost } from '../settings-general-sections';
import { SettingsSectionBase } from '../settings-general-dom';

const SHARE_LABELS: Record<ShareTarget, string> = {
    facebook: 'Facebook',
    x: 'X',
    mastodon: 'Mastodon',
    instagram: 'Instagram',
};

function shareTargets(host: SettingsGeneralSectionsHost): HTMLElement {
    const group = el('div', 'share-targets');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Share buttons');
    group.tabIndex = -1;
    for (const target of ALL_SHARE_TARGETS) {
        group.append(
            checkboxField(SHARE_LABELS[target] ?? target, host.shareTargets.includes(target), (checked) =>
                host.toggleShareTarget(target, checked),
            ),
        );
    }
    return group;
}

function mastodonRow(host: SettingsGeneralSectionsHost): HTMLElement {
    const row = el('div', 'share-row');
    const input = el('input');
    input.id = 'mastodon-host';
    input.type = 'text';
    input.inputMode = 'url';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = 'mastodon.social';
    input.value = host.mastodonHost;
    setFocusKey(input, 'input:mastodon-host');
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') void host.submitMastodonHost();
    });
    row.append(
        input,
        button('btn primary', 'Save', () => void host.submitMastodonHost()),
    );
    return row;
}

/** Sharing section: share targets and the Mastodon instance. */
export class SharingSection extends SettingsSectionBase<SettingsGeneralSectionsHost> {
    protected readonly title = 'Sharing';

    protected buildBody(host: SettingsGeneralSectionsHost): Node[] {
        const label = el('label', 'field-label', 'Mastodon instance');
        label.htmlFor = 'mastodon-host';
        const nodes: Node[] = [
            shareTargets(host),
            label,
            mastodonRow(host),
            hint('Article shares post through this instance, e.g. mastodon.social.'),
        ];
        if (host.shareStatus) nodes.push(statusLine(host.shareStatus, host.shareStatusError));
        return nodes;
    }
}
