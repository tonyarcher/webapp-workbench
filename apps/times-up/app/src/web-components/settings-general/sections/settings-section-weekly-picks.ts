import { readingPageApi } from '../../../services/api';
import { button, el, statusLine } from '../settings-general-dom';
import type { SettingsGeneralSectionsHost } from '../settings-general-sections';
import { SettingsSectionBase } from './settings-section-base';

/** Weekly picks panel state: the public link token is only shown once. */
export interface WeeklyPicksUiState {
    busy: boolean;
    status: string;
    statusError: boolean;
    slug: string;
    path: string;
}

export function freshWeeklyPicksState(): WeeklyPicksUiState {
    const state: WeeklyPicksUiState = { busy: false, status: '', statusError: false, slug: '', path: '' };
    return state;
}

/** Element surface the weekly-picks handlers need. */
export interface WeeklyPicksHost {
    wk: WeeklyPicksUiState;
    shadowRoot: ShadowRoot | null;
}

function wkFail(host: WeeklyPicksHost, message: string): void {
    host.wk.status = message;
    host.wk.statusError = true;
    host.wk = { ...host.wk };
}

/** Load current weekly-picks enablement and slug. */
export async function loadWeeklyPicks(host: WeeklyPicksHost): Promise<void> {
    host.wk = { ...host.wk, busy: true };
    try {
        const result = await readingPageApi.weeklyStatus();
        host.wk.slug = result.slug ?? host.wk.slug;
        host.wk.status = result.enabled ? 'Weekly picks are on.' : 'Weekly picks are off.';
        host.wk.statusError = false;
    } catch (err) {
        wkFail(host, err instanceof Error ? err.message : 'Could not load weekly picks');
    } finally {
        host.wk.busy = false;
        host.wk = { ...host.wk };
    }
}

async function runWeeklyAction(
    host: WeeklyPicksHost,
    action: () => Promise<{ path?: string | null | undefined }> | Promise<void>,
    done: string,
): Promise<void> {
    host.wk = { ...host.wk, busy: true };
    try {
        const result = await action();
        const path = result && typeof result === 'object' ? result.path : null;
        host.wk.path = path ?? '';
        host.wk.status = done;
        host.wk.statusError = false;
    } catch (err) {
        wkFail(host, err instanceof Error ? err.message : 'Weekly picks action failed');
    } finally {
        host.wk.busy = false;
        host.wk = { ...host.wk };
    }
}

/** Enable (or rename) the auto-built weekly page at the typed slug. */
export async function enableWeeklyPicks(host: WeeklyPicksHost): Promise<void> {
    const input = host.shadowRoot?.querySelector<HTMLInputElement>('input[data-wk-slug]');
    const slug = input?.value.trim() ?? host.wk.slug;
    await runWeeklyAction(
        host,
        async () => {
            const enabled = await readingPageApi.enableWeeklyPicks(slug);
            host.wk.slug = enabled.slug ?? slug;
            return enabled;
        },
        'Weekly picks on. Copy your public link below.',
    );
}

/** Revoke the public link and delete the page immediately. */
export async function disableWeeklyPicks(host: WeeklyPicksHost): Promise<void> {
    await runWeeklyAction(
        host,
        async () => readingPageApi.disableWeeklyPicks(),
        'Weekly picks off. The public link no longer works.',
    );
}

/** Rotate the public link token; the old link stops working. */
export async function regenerateWeeklyPicks(host: WeeklyPicksHost): Promise<void> {
    await runWeeklyAction(
        host,
        async () => {
            const rotated = await readingPageApi.regenerateWeeklyPicks();
            host.wk.slug = rotated.slug ?? host.wk.slug;
            return rotated;
        },
        'New public link issued. The old one no longer works.',
    );
}

function weeklyPicksForm(host: SettingsGeneralSectionsHost): HTMLElement {
    const wrap = el('div', 'weekly-picks-form');
    const label = el('p');
    label.textContent = 'A public page of your highlights, rebuilt every week. Anyone with the link can read it.';
    wrap.appendChild(label);
    const row = el('div');
    const input = el('input');
    input.type = 'text';
    input.placeholder = 'your-slug';
    input.value = host.wk.slug;
    input.setAttribute('data-wk-slug', '');
    input.setAttribute('aria-label', 'Weekly picks slug');
    row.appendChild(input);
    const actions: Array<[string, () => void]> = [
        ['Show link', () => void host.loadWeeklyPicks()],
        ['Enable', () => void host.enableWeeklyPicks()],
        ['New link', () => void host.regenerateWeeklyPicks()],
        ['Turn off', () => void host.disableWeeklyPicks()],
    ];
    for (const [text, action] of actions) {
        const btn = button('btn', text, action);
        btn.disabled = host.wk.busy;
        row.appendChild(btn);
    }
    wrap.appendChild(row);
    if (host.wk.path) {
        const path = el('code');
        path.textContent = host.wk.path;
        wrap.appendChild(path);
    }
    if (host.wk.status) wrap.appendChild(statusLine(host.wk.status, host.wk.statusError));
    return wrap;
}

/** Weekly picks section: slug opt-in and the one-time public link. */
export class WeeklyPicksSection extends SettingsSectionBase<SettingsGeneralSectionsHost> {
    protected readonly title = 'Weekly picks';

    protected buildBody(host: SettingsGeneralSectionsHost): Node[] {
        return [weeklyPicksForm(host)];
    }
}
