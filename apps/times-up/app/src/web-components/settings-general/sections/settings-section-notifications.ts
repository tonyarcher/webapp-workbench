import { checkboxField, el, hint, setFocusKey, statusLine } from '../settings-general-dom';
import {
    STATE_HINT,
    actionFor,
    buildBriefingSchedule,
    buildBrowserSurfaces,
    buildQuietHours,
    buildWebPush,
} from '../settings-general-notifications';
import type { SettingsGeneralSectionsHost } from '../settings-general-sections';
import { SettingsSectionBase } from '../settings-general-dom';

/** Browser surfaces section: notifications, quiet hours, briefings, push, install. */
export class NotificationsSection extends SettingsSectionBase<SettingsGeneralSectionsHost> {
    // host satisfies the narrower notifications host structurally
    protected readonly title = 'Browser surfaces';

    protected override decorateRoot(root: HTMLElement): void {
        root.setAttribute('data-setting', 'notifications');
    }

    protected buildBody(host: SettingsGeneralSectionsHost): Node[] {
        const nodes: Node[] = [
            checkboxField('Notifications', host.notificationsEnabled, (enabled) =>
                host.setNotificationsEnabled(enabled),
            ),
            hint(
                'Master switch for alerts and breaking stories on all your devices. Per-alert push toggles and quiet hours still apply on top.',
            ),
        ];
        const action = actionFor(host);
        if (action) {
            // One stable key across the three states, so a repaint after the prompt
            // puts keyboard focus back on the same control instead of the body.
            setFocusKey(action, 'button:notifications');
            const actions = el('div', 'view-actions');
            actions.append(action);
            nodes.push(actions);
        }
        nodes.push(hint(STATE_HINT[host.notificationState]));
        if (host.notificationState !== 'unsupported') {
            nodes.push(
                hint(
                    'Notification payloads carry a short label and a count. No article titles, bodies, or account details.',
                ),
            );
        }
        nodes.push(buildQuietHours(host));
        nodes.push(buildBriefingSchedule(host));
        if (host.notificationState === 'granted') nodes.push(buildWebPush(host));
        nodes.push(buildBrowserSurfaces(host));
        if (host.notificationStatus) nodes.push(statusLine(host.notificationStatus, host.notificationStatusError));
        return nodes;
    }
}
