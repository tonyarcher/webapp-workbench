import { authedFetch } from '../../../services/api/api-client';
import { loadUsageCounts, usageFeatureLabel, USAGE_FEATURES, type UsageFeature } from '../../../services/storage/usage';
import { parseTrends } from '../../../services/storage/trends';
import { checkboxField, el, hint } from '../settings-general-dom';
import type { SettingsGeneralSectionsHost } from '../settings-general-sections';
import { SettingsSectionBase } from '../settings-general-dom';

/** Privacy & usage section: anonymous feature counts and reader trends. */
export class UsageSection extends SettingsSectionBase<SettingsGeneralSectionsHost> {
    protected readonly title = 'Privacy & usage';

    protected buildBody(host: SettingsGeneralSectionsHost): Node[] {
        const nodes: Node[] = [
            checkboxField('Share anonymous feature-use counts', host.usageEnabled, (checked) =>
                host.setUsageEnabled(checked),
            ),
            hint(
                'When on, the app sends daily counts for which screens were opened. No article titles, URLs, accounts, or reading history are sent.',
            ),
        ];
        const counts = loadUsageCounts();
        const list = el('ul', 'usage-counts');
        for (const feature of USAGE_FEATURES as readonly UsageFeature[]) {
            const count = counts.counts[feature] ?? 0;
            const item = el('li', 'usage-count-row');
            item.append(el('span', undefined, usageFeatureLabel(feature)), el('span', 'usage-count', String(count)));
            list.append(item);
        }
        nodes.push(el('div', 'field-label', "Today's local counts"), list);
        const trendsList = el('ul', 'usage-trends');
        trendsList.setAttribute('aria-label', 'Reader trends, last 7 days');
        nodes.push(el('div', 'field-label', 'Reader trends (last 7 days, anonymous)'), trendsList);
        void authedFetch('/usage/trends')
            .then(async (res) => (res.ok ? parseTrends(await res.json()) : null))
            .then((trends) => {
                if (!trends || !trends.rows.length) {
                    trendsList.appendChild(
                        el(
                            'li',
                            'usage-count-row',
                            'No trends yet — counts appear once at least 10 readers use a feature this week.',
                        ),
                    );
                    return;
                }
                for (const row of trends.rows) {
                    const item = el('li', 'usage-count-row');
                    item.append(
                        el('span', undefined, usageFeatureLabel(row.feature)),
                        el('span', 'usage-count', String(row.count)),
                    );
                    trendsList.appendChild(item);
                }
            })
            .catch(() => undefined);
        return nodes;
    }
}
