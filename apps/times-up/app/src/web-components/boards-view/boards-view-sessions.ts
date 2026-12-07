import { stalenessLabel, type ResearchSession } from '../../services/storage/sessions';
import { formatDate } from '../../packages/util/dates';

/** Boards-view callbacks for the research sessions panel (L4). */
export interface SessionsPanelHost {
    sessions: ResearchSession[];
    newRowCounts: Map<string, number | null>;
    onResumeSession(session: ResearchSession): void;
    onDeleteSession(session: ResearchSession): void;
}

export function buildSessionsSection(host: SessionsPanelHost): HTMLElement {
    const section = document.createElement('section');
    section.className = 'sessions-section';
    const heading = document.createElement('h3');
    heading.textContent = `Research sessions (${host.sessions.length})`;
    section.appendChild(heading);
    if (host.sessions.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'sessions-empty';
        empty.textContent = 'No saved sessions yet. Use Save session in the header while researching.';
        section.appendChild(empty);
        return section;
    }
    const list = document.createElement('ul');
    list.className = 'sessions-list';
    for (const session of host.sessions) list.appendChild(buildSessionRow(host, session));
    section.appendChild(list);
    return section;
}

function buildSessionRow(host: SessionsPanelHost, session: ResearchSession): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'session-row';
    const open = document.createElement('button');
    open.className = 'session-open';
    open.textContent = session.name;
    open.addEventListener('click', () => host.onResumeSession(session));
    li.appendChild(open);
    const meta = document.createElement('span');
    meta.className = 'session-meta';
    const count = host.newRowCounts.get(session.id) ?? null;
    meta.textContent = `${formatDate(session.lastTouchedAt)} · ${stalenessLabel(session.savedAt, count)}`;
    li.appendChild(meta);
    const remove = document.createElement('button');
    remove.className = 'btn danger';
    remove.textContent = 'Delete';
    remove.setAttribute('aria-label', `Delete session ${session.name}`);
    remove.addEventListener('click', () => host.onDeleteSession(session));
    li.appendChild(remove);
    return li;
}
