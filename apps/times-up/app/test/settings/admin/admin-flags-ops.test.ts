import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    AdminFlagsOpsSection,
    type AdminFlagsOpsUiState,
    freshAdminFlagsOpsState,
} from '../../../src/web-components/settings/forms/admin/settings-section-admin-flags-ops';
import type { PanelHost } from '../../../src/web-components/settings/sections';

describe('admin flags ops section', () => {
    it('renders hot and staged rows with preview/apply/revert wired', () => {
        const previewed: string[] = [];
        const applied: string[] = [];
        const reverted: string[] = [];
        let loads = 0;
        const state: AdminFlagsOpsUiState = {
            ...freshAdminFlagsOpsState(),
            isAdmin: true,
            rows: [
                {
                    key: 'interests.importEnabled',
                    description: 'Allow interest imports',
                    kind: 'bool',
                    currentValue: 'true',
                    source: 'env',
                    envName: 'INTERESTS_IMPORT_ENABLED',
                    minValue: null,
                    maxValue: null,
                    hotReloadable: true,
                    stagedValue: null,
                },
                {
                    key: 'storage.purgeAfterDays',
                    description: 'Delete cold bodies older than this (staged)',
                    kind: 'int',
                    currentValue: '365',
                    source: 'staged',
                    envName: 'TIMES_UP_BODY_PURGE_AFTER_DAYS',
                    minValue: 1,
                    maxValue: 3650,
                    hotReloadable: false,
                    stagedValue: '90',
                },
            ],
            drafts: { 'interests.importEnabled': 'false', 'storage.purgeAfterDays': '90' },
            previews: {
                'interests.importEnabled': {
                    key: 'interests.importEnabled',
                    value: 'false',
                    effect: 'Applies immediately, no restart needed.',
                    dryRunCount: null,
                    confirmToken: 'tok',
                },
            },
        };
        const host = {
            flagsOps: state,
            loadAdminFlagsOps: () => {
                loads += 1;
            },
            previewAdminFlag: (key: string) => {
                previewed.push(key);
            },
            applyAdminFlag: (key: string) => {
                applied.push(key);
            },
            revertAdminFlag: (key: string) => {
                reverted.push(key);
            },
        } as unknown as PanelHost;
        const section = new AdminFlagsOpsSection();
        expect(section.isVisible(host)).to.equal(true);
        const root = section.build(host);
        const text = root.textContent ?? '';
        expect(text).to.include('Allow interest imports');
        expect(text).to.include('applies immediately');
        expect(text).to.include('staged for next deploy');
        expect(text).to.include('Applies immediately, no restart needed.');
        const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button'));
        const byText = (label: string): HTMLButtonElement => {
            const found = buttons.find((b) => b.textContent === label);
            expect(found).to.not.equal(undefined);
            return found!;
        };
        byText('Load flags').click();
        expect(loads).to.equal(1);
        byText('Preview').click();
        expect(previewed).to.deep.equal(['interests.importEnabled']);
        byText('Apply').click();
        expect(applied).to.deep.equal(['interests.importEnabled']);
        byText('Revert to env').click();
        expect(reverted).to.deep.equal(['storage.purgeAfterDays']);
    });

    it('editing a draft clears its staged preview', () => {
        let loads = 0;
        const state: AdminFlagsOpsUiState = {
            ...freshAdminFlagsOpsState(),
            isAdmin: true,
            rows: [
                {
                    key: 'interests.importEnabled',
                    description: 'Allow interest imports',
                    kind: 'bool',
                    currentValue: 'true',
                    source: 'env',
                    envName: 'INTERESTS_IMPORT_ENABLED',
                    minValue: null,
                    maxValue: null,
                    hotReloadable: true,
                    stagedValue: null,
                },
            ],
            drafts: { 'interests.importEnabled': 'false' },
            previews: {
                'interests.importEnabled': {
                    key: 'interests.importEnabled',
                    value: 'false',
                    effect: 'Applies immediately',
                    dryRunCount: null,
                    confirmToken: 'tok',
                },
            },
        };
        const host = {
            flagsOps: state,
            loadAdminFlagsOps: () => {
                loads += 1;
            },
            previewAdminFlag: () => undefined,
            applyAdminFlag: () => undefined,
            revertAdminFlag: () => undefined,
        } as unknown as PanelHost;
        const section = new AdminFlagsOpsSection();
        const root = section.build(host);
        const select = root.querySelector<HTMLSelectElement>('select');
        expect(select).to.not.equal(null);
        select!.value = 'true';
        select!.dispatchEvent(new Event('change'));
        const rebuilt = section.build(host);
        const apply = Array.from(rebuilt.querySelectorAll<HTMLButtonElement>('button')).find(
            (b) => b.textContent === 'Apply',
        );
        expect(apply).to.equal(undefined);
        expect(loads).to.equal(0);
    });

    it('stays hidden for non-admins', () => {
        const host = { flagsOps: freshAdminFlagsOpsState() } as unknown as PanelHost;
        expect(new AdminFlagsOpsSection().isVisible(host)).to.equal(false);
    });
});
