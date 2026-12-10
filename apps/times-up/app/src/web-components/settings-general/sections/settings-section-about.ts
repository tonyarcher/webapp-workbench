import { APP_COMMIT, APP_VERSION, BUILD_TIME } from '../../../generated/version-history';
import { button, el, hint, historyList } from '../settings-general-dom';
import type { SettingsGeneralSectionsHost } from '../settings-general-sections';
import { SettingsSectionBase } from './settings-section-base';

/** About section: version, build date, and the release-history toggle. */
export class AboutSection extends SettingsSectionBase<SettingsGeneralSectionsHost> {
    protected readonly title = 'About';

    protected buildBody(host: SettingsGeneralSectionsHost): Node[] {
        const built = BUILD_TIME ? new Date(BUILD_TIME).toLocaleDateString() : '';
        const actions = el('div', 'view-actions');
        const history = button('btn', host.showHistory ? 'Hide version history' : "What's new", () =>
            host.toggleHistory(),
        );
        history.setAttribute('data-setting', 'version-history');
        actions.append(history);
        const nodes: Node[] = [
            hint('Version ' + APP_VERSION + ' · ' + APP_COMMIT + (built ? ' · ' + built : ''), 'about-meta'),
            actions,
        ];
        if (host.showHistory) nodes.push(historyList());
        return nodes;
    }
}
