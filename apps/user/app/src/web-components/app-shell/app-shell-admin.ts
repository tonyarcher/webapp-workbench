import {
    API_VERSION_HEADERS,
    adminAppAccessUrl,
    appAccessUrl,
    readAdminGrants,
    readAppAccess,
    readErr,
} from '../../services/api';

export interface AppAccessGrant {
    id: string;
    username: string;
    app: string;
    role: string;
}

/**
 * The narrow host interface the admin helpers need. The shell passes itself;
 * the helpers own the /me/access probe and the grant list refresh, never DOM.
 */
export interface AdminHost {
    isConnected: boolean;
    isAdmin: boolean;
    adminGrants: AppAccessGrant[];
    adminError: string;
    render(): void;
    failNetwork(): void;
    postJson(url: string, payload: unknown, signal: AbortSignal): Promise<{ ok: boolean; body: unknown }>;
    deleteJson(url: string, signal: AbortSignal): Promise<{ ok: boolean; body: unknown }>;
}

/** The accounts app slug whose admin role unlocks grant management. */
const ADMIN_APP = 'user-web';
const ADMIN_ROLE = 'admin';

/**
 * Probe whether the signed-in user holds the admin role, then load the grant
 * list. Fails closed: any error leaves the section hidden.
 */
export async function loadAccessAdmin(host: AdminHost, signal: AbortSignal): Promise<void> {
    try {
        const probe = await fetch(appAccessUrl(ADMIN_APP), {
            signal,
            credentials: 'include',
            headers: { ...API_VERSION_HEADERS },
        });
        if (!host.isConnected || !probe.ok) return;
        const access = readAppAccess(await probe.json().catch(() => null));
        if (!access || access.role !== ADMIN_ROLE) return;
        host.isAdmin = true;
        await refreshAdminGrants(host, signal);
    } catch {
        return;
    }
}

export async function submitAdminGrant(
    host: AdminHost,
    username: string,
    app: string,
    role: string,
    signal: AbortSignal,
): Promise<void> {
    try {
        const result = await host.postJson(adminAppAccessUrl(), { username, app, role }, signal);
        if (!host.isConnected) return;
        if (!result.ok) {
            host.adminError = readErr(result.body);
            host.render();
            return;
        }
        host.adminError = '';
        await refreshAdminGrants(host, signal);
    } catch {
        host.failNetwork();
    }
}

export async function removeAdminGrant(host: AdminHost, id: string, signal: AbortSignal): Promise<void> {
    try {
        const result = await host.deleteJson(`${adminAppAccessUrl()}/${id}`, signal);
        if (!host.isConnected) return;
        if (!result.ok) {
            host.adminError = readErr(result.body);
            host.render();
            return;
        }
        host.adminError = '';
        await refreshAdminGrants(host, signal);
    } catch {
        host.failNetwork();
    }
}

async function refreshAdminGrants(host: AdminHost, signal: AbortSignal): Promise<void> {
    const response = await fetch(adminAppAccessUrl(), {
        signal,
        credentials: 'include',
        headers: { ...API_VERSION_HEADERS },
    });
    if (!host.isConnected) return;
    const grants = response.ok ? readAdminGrants(await response.json().catch(() => null)) : null;
    if (grants) host.adminGrants = grants;
    host.render();
}
/**
 * The grants section rendered on the home view for admins only. Grant state
 * lives on the host; this builder only reads it and forwards intents.
 */
export function adminSection(
    grants: AppAccessGrant[],
    error: string,
    onAdd: (username: string, app: string, role: string) => void,
    onRemove: (id: string) => void,
): HTMLElement {
    const section = document.createElement('section');
    section.className = 'admin';
    const heading = document.createElement('h2');
    heading.textContent = 'App access grants';
    const intro = document.createElement('p');
    intro.className = 'lead';
    intro.textContent =
        'Who may use which app, and at which role. The gateway checks these grants before serving login-protected apps such as Schema docs.';
    section.append(heading, intro);
    if (error) {
        const alert = document.createElement('p');
        alert.className = 'lead';
        alert.setAttribute('role', 'alert');
        alert.textContent = error;
        section.appendChild(alert);
    }
    const list = document.createElement('ul');
    list.className = 'admin-grants';
    for (const grant of grants) {
        list.appendChild(grantRow(grant, onRemove));
    }
    section.appendChild(list);
    section.appendChild(grantForm(onAdd));
    return section;
}

function grantRow(grant: AppAccessGrant, onRemove: (id: string) => void): HTMLElement {
    const row = document.createElement('li');
    const text = document.createElement('span');
    text.textContent = `${grant.username} — ${grant.app} (${grant.role})`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'logout';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove grant for ${grant.username} on ${grant.app}`);
    remove.addEventListener('click', () => onRemove(grant.id));
    row.append(text, remove);
    return row;
}

function grantForm(onAdd: (username: string, app: string, role: string) => void): HTMLElement {
    const form = document.createElement('form');
    form.className = 'admin-form';
    const username = textField(form, 'admin-username', 'Username');
    const app = textField(form, 'admin-app', 'App');
    const role = textField(form, 'admin-role', 'Role');
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'logout';
    submit.textContent = 'Add grant';
    form.appendChild(submit);
    form.addEventListener('submit', (event: Event) => {
        event.preventDefault();
        const name = username.value.trim();
        const appName = app.value.trim();
        const grantRole = role.value.trim();
        if (name !== '' && appName !== '' && grantRole !== '') onAdd(name, appName, grantRole);
    });
    return form;
}

function textField(form: HTMLFormElement, id: string, label: string): HTMLInputElement {
    const wrap = document.createElement('div');
    const caption = document.createElement('label');
    caption.htmlFor = id;
    caption.textContent = label;
    const input = document.createElement('input');
    input.id = id;
    input.name = id;
    input.required = true;
    wrap.append(caption, input);
    form.appendChild(wrap);
    return input;
}
