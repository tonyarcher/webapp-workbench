import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    AdminPushOpsSection,
    type AdminPushOpsUiState,
    freshAdminPushOpsState,
} from '../../../src/web-components/settings/forms/admin/settings-section-admin-push-ops';
import type { PanelHost } from '../../../src/web-components/settings/sections';

describe('admin push ops section', () => {
    it('renders delivery, pending, alerts, and quiet hours with actions wired', () => {
        let loads = 0;
        let tests = 0;
        const state: AdminPushOpsUiState = {
            ...freshAdminPushOpsState(),
            isAdmin: true,
            data: {
                subscriptionTotal: 3,
                subscriptionUsers: 2,
                subscriptionsByPlatform: [
                    { platform: 'chrome/android', count: 1 },
                    { platform: 'firefox', count: 1 },
                    { platform: 'apple', count: 1 },
                ],
                operatorSubscriptions: 2,
                sent30d: 10,
                gone30d: 1,
                failed30d: 2,
                briefingsToday: 1,
                pendingAlerts: 2,
                pendingClusters: 7,
                alerts: [
                    {
                        id: 'a1',
                        title: 'Rust',
                        pushEnabled: true,
                        hitCount: 5,
                        deliveredBaseline: 3,
                    },
                ],
                notificationsEnabled: true,
                quietHours: {
                    enabled: true,
                    startMinute: 1320,
                    endMinute: 420,
                    zoneId: 'Europe/London',
                    currentlyQuiet: false,
                },
            },
        };
        const host = {
            pushOps: state,
            loadAdminPushOps: () => {
                loads += 1;
            },
            sendPushTest: () => {
                tests += 1;
            },
        } as unknown as PanelHost;
        const section = new AdminPushOpsSection();
        expect(section.isVisible(host)).to.equal(true);
        const root = section.build(host);
        const text = root.textContent ?? '';
        expect(text).to.include('3 subscriptions across 2 users');
        expect(text).to.include('sent 10');
        expect(text).to.include('briefings today 1');
        expect(text).to.include('2 alert hits and 7 breaking-cluster updates');
        expect(text).to.include('Rust: 5 hits');
        expect(text).to.include('delivered baseline 3');
        expect(text).to.include('22:00-07:00');
        expect(text).to.include('not quiet right now');
        const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button'));
        const byText = (label: string): HTMLButtonElement => {
            const found = buttons.find((b) => b.textContent === label);
            expect(found).to.not.equal(undefined);
            return found!;
        };
        byText('Load push ops').click();
        expect(loads).to.equal(1);
        byText('Send test push').click();
        expect(tests).to.equal(1);
    });

    it('stays hidden for non-admins', () => {
        const host = { pushOps: freshAdminPushOpsState() } as unknown as PanelHost;
        expect(new AdminPushOpsSection().isVisible(host)).to.equal(false);
    });
});
