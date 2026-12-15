import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    AdminAuditOpsSection,
    type AdminAuditOpsUiState,
    freshAdminAuditOpsState,
} from '../../../src/web-components/settings/forms/admin/settings-section-admin-audit-ops';
import type { PanelHost } from '../../../src/web-components/settings/sections';

describe('admin audit ops section', () => {
    it('renders access counters, timeline rows, and exports wired', () => {
        let loads = 0;
        const exports: string[] = [];
        const state: AdminAuditOpsUiState = {
            ...freshAdminAuditOpsState(),
            isAdmin: true,
            timeline: {
                rows: [
                    {
                        id: 'r1',
                        actor: 'user-1',
                        action: 'admin.feeds.pause',
                        detail: 'feed=x',
                        createdAt: 1_700_000_000_000,
                    },
                ],
                retentionDays: 180,
            },
            access: {
                windowDays: 30,
                authRejections: [{ key: 'expired', count: 3 }],
                httpByStatusClass: [{ key: '2xx', count: 100 }],
                adminByStatusClass: [{ key: '4xx', count: 5 }],
                httpLatencyBuckets: [{ key: 'lt50', count: 80 }],
                auditRetentionDays: 180,
                userApiAuthNote: 'Sign-in counts live in user-api.',
            },
        };
        const host = {
            auditOps: state,
            loadAdminAuditOps: () => {
                loads += 1;
            },
            exportAdminAudit: (format: string) => {
                exports.push(format);
            },
        } as unknown as PanelHost;
        const section = new AdminAuditOpsSection();
        expect(section.isVisible(host)).to.equal(true);
        const text = section.build(host).textContent ?? '';
        expect(text).to.include('expired 3');
        expect(text).to.include('2xx 100');
        expect(text).to.include('Audit retention: 180 days');
        expect(text).to.include('admin.feeds.pause');
        expect(text).to.include('user-1');
        const root = section.build(host);
        const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button'));
        const byText = (label: string): HTMLButtonElement => {
            const found = buttons.find((b) => b.textContent === label);
            expect(found).to.not.equal(undefined);
            return found!;
        };
        byText('Load audit').click();
        expect(loads).to.equal(1);
        byText('Export JSON').click();
        byText('Export text').click();
        expect(exports).to.deep.equal(['json', 'text']);
    });

    it('stays hidden for non-admins', () => {
        const host = { auditOps: freshAdminAuditOpsState() } as unknown as PanelHost;
        expect(new AdminAuditOpsSection().isVisible(host)).to.equal(false);
    });
});
