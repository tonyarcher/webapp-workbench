import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { RUNBOOK_STEPS, runbookPanel } from '../../src/web-components/settings/sections/settings-section-admin-storage';

describe('admin storage runbook panel', () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

    afterEach(() => {
        if (originalClipboard) {
            Object.defineProperty(navigator, 'clipboard', originalClipboard);
        } else {
            delete (navigator as { clipboard?: unknown }).clipboard;
        }
    });
    it('lists the manual reclamation commands from DB_SCALE_PLAN.md', () => {
        const panel = runbookPanel();
        const text = panel.textContent ?? '';
        for (const step of RUNBOOK_STEPS) {
            expect(text).to.include(step.command);
        }
        expect(text).to.include('REINDEX INDEX CONCURRENTLY idx_articles_search_trgm');
        expect(text).to.include('VACUUM (FULL) article_bodies');
        expect(text).to.include('VACUUM (FULL) articles');
        expect(text).to.include('never runs them');
    });

    it('copies a command when its copy button is clicked', async () => {
        let copied = '';
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {
                writeText: async (value: string): Promise<void> => {
                    copied = value;
                },
            },
        });
        const panel = runbookPanel();
        const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button'));
        expect(buttons.length).to.equal(RUNBOOK_STEPS.length);
        buttons[0]!.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(copied).to.equal(RUNBOOK_STEPS[0]!.command);
    });
});
