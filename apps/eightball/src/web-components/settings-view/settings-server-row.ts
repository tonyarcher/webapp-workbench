import { activateServer, removeServer } from '../../mutations';
import { softwareDisplayName } from '../../services/canonical/capabilities';
import type { ServerRecord } from '../../types';
import { append, element as make } from '../vanilla-element';

export function renderServerRow(server: ServerRecord, activeInstance: string): HTMLElement {
    const active = server.host === activeInstance;
    const baseLabel = softwareDisplayName(server.software, server.capabilities);
    const versionSuffix = server.capabilities?.softwareVersion ? ` ${server.capabilities.softwareVersion}` : '';
    const softwareLabel = `${baseLabel}${versionSuffix}`;
    const row = make('div', `server-row${active ? ' active' : ''}`);
    const main = make('span', 'server-main');
    append(
        main,
        make('span', 'server-name', server.name),
        make('span', 'server-host', `${server.host} · ${softwareLabel}`),
    );
    row.appendChild(main);
    if (active) {
        row.appendChild(make('span', 'active-mark', 'Active'));
    } else {
        const activate = make('button', 'row-button', 'Make active');
        activate.addEventListener('click', () => activateServer(server));
        row.appendChild(activate);
    }
    const remove = make('button', 'row-button danger', 'Remove');
    remove.title = 'Remove server and its saved login';
    remove.addEventListener('click', () => {
        void removeServer(server.host).catch((error) => console.error('removeServer failed', error));
    });
    row.appendChild(remove);
    return row;
}
