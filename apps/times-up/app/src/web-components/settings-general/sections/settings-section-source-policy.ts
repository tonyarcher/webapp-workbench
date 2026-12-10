import { sourcesApi, type ConnectorAuditResult } from '../../../services/api';
import { button, el, statusLine } from '../settings-general-dom';
import type { SettingsGeneralSectionsHost } from '../settings-general-sections';
import { SettingsSectionBase } from './settings-section-base';

const TEXTAREA_ROWS = 3;

/** Source-policy panel state: domain lists, paused kinds, audit trail. */
export interface SourcePolicyUiState {
    busy: boolean;
    status: string;
    statusError: boolean;
    denied: string;
    allowed: string;
    paused: string[];
    audit: ConnectorAuditResult[];
}

export function freshSourcePolicyState(): SourcePolicyUiState {
    const state: SourcePolicyUiState = {
        busy: false,
        status: '',
        statusError: false,
        denied: '',
        allowed: '',
        paused: [],
        audit: [],
    };
    return state;
}

/** Element surface the source-policy handlers need. */
export interface SourcePolicyHost {
    sp: SourcePolicyUiState;
    shadowRoot: ShadowRoot | null;
}

const PAUSABLE_KINDS = ['rss', 'scrape', 'browser', 'activitypub', 'atprotocol', 'youtube', 'reddit', 'newsletter'];

function spFail(host: SourcePolicyHost, message: string): void {
    host.sp.status = message;
    host.sp.statusError = true;
    host.sp = { ...host.sp };
}

/** Load the saved domain lists, paused kinds, and recent audit entries. */
export async function loadSourcePolicy(host: SourcePolicyHost): Promise<void> {
    host.sp = { ...host.sp, busy: true };
    try {
        const policy = await sourcesApi.sourcePolicy();
        host.sp.denied = policy.deniedHosts.join('\n');
        host.sp.allowed = policy.allowedHosts.join('\n');
        host.sp.paused = policy.pausedKinds;
        host.sp.audit = await sourcesApi.auditTrail();
        host.sp.status = 'Source policy loaded.';
        host.sp.statusError = false;
    } catch (err) {
        spFail(host, err instanceof Error ? err.message : 'Could not load source policy');
    } finally {
        host.sp = { ...host.sp, busy: false };
    }
}

/** Save domain lists and paused kinds from the form fields. */
export async function saveSourcePolicy(host: SourcePolicyHost): Promise<void> {
    const paused = PAUSABLE_KINDS.filter(
        (kind) =>
            host.shadowRoot?.querySelector<HTMLInputElement>('input[data-sp-kind="' + kind + '"]')?.checked ?? false,
    );
    const readHosts = (selector: string): string[] =>
        (host.shadowRoot?.querySelector<HTMLTextAreaElement>(selector)?.value ?? '')
            .split(/[\s,;]+/)
            .map((part) => part.trim())
            .filter((part) => part !== '');
    const denied = readHosts('textarea[data-sp-denied]');
    const allowed = readHosts('textarea[data-sp-allowed]');
    // Write the typed values back first so the busy repaint cannot wipe drafts.
    host.sp = { ...host.sp, busy: true, denied: denied.join('\n'), allowed: allowed.join('\n'), paused };
    try {
        const saved = await sourcesApi.updateSourcePolicy({
            deniedHosts: denied,
            allowedHosts: allowed,
            pausedKinds: paused,
        });
        host.sp.denied = saved.deniedHosts.join('\n');
        host.sp.allowed = saved.allowedHosts.join('\n');
        host.sp.paused = saved.pausedKinds;
        try {
            host.sp.audit = await sourcesApi.auditTrail();
        } catch {
            // Policy saved; a stale audit list is not a save failure.
        }
        host.sp.status = 'Source policy saved.';
        host.sp.statusError = false;
    } catch (err) {
        spFail(host, err instanceof Error ? err.message : 'Could not save source policy');
    } finally {
        host.sp = { ...host.sp, busy: false };
    }
}

function hostField(labelText: string, selector: string, value: string): HTMLElement {
    const wrap = el('label');
    wrap.appendChild(el('span', undefined, labelText));
    const area = el('textarea');
    area.value = value;
    area.setAttribute(selector, '');
    area.rows = TEXTAREA_ROWS;
    wrap.appendChild(area);
    return wrap;
}

function sourcePolicyForm(host: SettingsGeneralSectionsHost): HTMLElement {
    const wrap = el('div', 'source-policy-form');
    const label = el('p');
    label.textContent =
        'Which domains and connector kinds this account may follow. Denied hosts win over allowed ones.';
    wrap.appendChild(label);
    wrap.appendChild(hostField('Denied hosts (one per line)', 'data-sp-denied', host.sp.denied));
    wrap.appendChild(hostField('Allowed hosts (blank = any)', 'data-sp-allowed', host.sp.allowed));
    const kinds = el('div');
    for (const kind of PAUSABLE_KINDS) {
        const checkbox = el('input');
        checkbox.type = 'checkbox';
        checkbox.checked = host.sp.paused.includes(kind);
        checkbox.setAttribute('data-sp-kind', kind);
        const text = el('span', undefined, kind);
        const item = el('label');
        item.append(checkbox, text);
        kinds.appendChild(item);
    }
    wrap.appendChild(kinds);
    const row = el('div');
    const load = button('btn', 'Load policy', () => void host.loadSourcePolicy());
    load.disabled = host.sp.busy;
    const save = button('btn primary', 'Save policy', () => void host.saveSourcePolicy());
    save.disabled = host.sp.busy;
    row.append(load, save);
    wrap.appendChild(row);
    if (host.sp.audit.length > 0) {
        const list = el('ul', 'audit-list');
        for (const entry of host.sp.audit) {
            const when = new Date(entry.createdAt).toLocaleString();
            const line = entry.action + ' ' + entry.detail + ' · ' + when;
            list.appendChild(el('li', undefined, line));
        }
        wrap.appendChild(list);
    }
    if (host.sp.status) wrap.appendChild(statusLine(host.sp.status, host.sp.statusError));
    return wrap;
}

/** Source policy section: domain lists, paused connector kinds, audit trail. */
export class SourcePolicySection extends SettingsSectionBase<SettingsGeneralSectionsHost> {
    protected readonly title = 'Source policy';

    protected buildBody(host: SettingsGeneralSectionsHost): Node[] {
        return [sourcePolicyForm(host)];
    }
}
