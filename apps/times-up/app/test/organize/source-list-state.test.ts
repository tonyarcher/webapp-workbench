// A pulled server map must reach every reactive sidebar field, not just the
// view order: otherwise a fresh sign-in keeps the old sort, filters, and
// Today settings until a reload, even though localStorage already changed.
import '../test-setup';
import { expect } from '@esm-bundle/chai';
import { reloadSyncedSettings } from '../../src/web-components/source-list/feeds/source-list-state';

const EXPECTED_PER_FOLDER = 3;

function syncedHost(): Record<string, unknown> & { updated: boolean } {
    return {
        feedSort: 'alpha',
        hideReadByFolder: {},
        ignoredFolders: {},
        interestingShadow: {},
        interestingOrder: [],
        viewsOrder: [],
        todaySettings: { excludedFolderIds: [], perFolder: 5, unreadOnly: true, listView: 'medium' },
        updated: false,
        requestUpdate(): void {
            this.updated = true;
        },
    };
}

describe('reloadSyncedSettings', () => {
    afterEach(() => {
        localStorage.clear();
        document.body.replaceChildren();
    });

    it('re-reads every synced field the sidebar owns', () => {
        localStorage.setItem('times-up:feed-sort', 'unread');
        localStorage.setItem('times-up:hide-read-by-folder', JSON.stringify({ f1: true }));
        localStorage.setItem('times-up:ignored-folders', JSON.stringify({ f9: true }));
        localStorage.setItem('times-up:interesting-shadow', JSON.stringify({ f1: true }));
        localStorage.setItem('times-up:interesting-order', JSON.stringify(['f1']));
        localStorage.setItem('times-up:views-order', JSON.stringify(['today', 'all']));
        localStorage.setItem(
            'times-up:today-settings',
            JSON.stringify({ excludedFolderIds: [], perFolder: 3, unreadOnly: true, listView: 'cards' }),
        );
        const host = syncedHost();
        reloadSyncedSettings(host as never);
        expect(host['feedSort']).to.equal('unread');
        expect(host['hideReadByFolder']).to.deep.equal({ f1: true });
        expect(host['ignoredFolders']).to.deep.equal({ f9: true });
        expect(host['interestingShadow']).to.deep.equal({ f1: true });
        expect(host['interestingOrder']).to.deep.equal(['f1']);
        expect((host['viewsOrder'] as string[]).slice(0, 2)).to.deep.equal(['today', 'all']);
        expect((host['todaySettings'] as { perFolder: number }).perFolder).to.equal(EXPECTED_PER_FOLDER);
        expect(host.updated).to.equal(true);
    });
});
