import '../../test-setup';
import { expect } from '@esm-bundle/chai';
import {
    AdminBackupSection,
    freshAdminBackupState,
    type AdminBackupUiState,
} from '../../../src/web-components/settings/forms/settings-section-admin-backup';
import type { PanelHost } from '../../../src/web-components/settings/sections';

describe('admin backup section', () => {
    it('renders observations, drill status, and checklist wired to the host', () => {
        const recorded: Array<[number, number]> = [];
        const checklist: Array<[string, boolean]> = [];
        let drillsRun = 0;
        const state: AdminBackupUiState = {
            ...freshAdminBackupState(),
            isAdmin: true,
            data: {
                latestObservation: {
                    recordedAt: 1_700_000_000_000,
                    durationMinutes: 12,
                    ageMinutes: 45,
                    recordedBy: 'user-1',
                },
                recentObservations: [],
                lastDrill: {
                    ranAt: 1_700_000_100_000,
                    result: 'success',
                    detail: 'scratch object round-trip ok',
                    ranBy: 'user-1',
                },
                envBackupMinutes: 7,
            },
        };
        const host = {
            backup: state,
            loadAdminBackup: () => undefined,
            recordBackupObservation: (durationMinutes: number, ageMinutes: number) => {
                recorded.push([durationMinutes, ageMinutes]);
            },
            runBackupDrill: () => {
                drillsRun++;
            },
            setChecklistStep: (step: string, done: boolean) => {
                checklist.push([step, done]);
            },
        } as unknown as PanelHost;
        const section = new AdminBackupSection();
        expect(section.isVisible(host)).to.equal(true);
        const root = section.build(host);
        const text = root.textContent ?? '';
        expect(text).to.include('12 min backup');
        expect(text).to.include('success');
        expect(text).to.include('REINDEX INDEX CONCURRENTLY');
        const inputs = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="number"]'));
        const durationMinutes = 25;
        const ageMinutes = 90;
        inputs[0]!.value = String(durationMinutes);
        inputs[1]!.value = String(ageMinutes);
        const record = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
            (b) => b.textContent === 'Record observation',
        );
        record!.click();
        expect(recorded).to.deep.equal([[durationMinutes, ageMinutes]]);
        const drill = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
            (b) => b.textContent === 'Run restore drill',
        );
        drill!.click();
        expect(drillsRun).to.equal(1);
        const boxes = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
        const reindexBox = boxes.find((b) => b.closest('div')?.textContent?.includes('Rebuild the search index'));
        reindexBox!.checked = true;
        reindexBox!.dispatchEvent(new Event('change', { bubbles: true }));
        reindexBox!.dispatchEvent(new Event('input', { bubbles: true }));
        expect(checklist).to.deep.equal([['reindex', true]]);
    });

    it('stays hidden for non-admins', () => {
        const host = { backup: freshAdminBackupState() } as unknown as PanelHost;
        expect(new AdminBackupSection().isVisible(host)).to.equal(false);
    });
});
