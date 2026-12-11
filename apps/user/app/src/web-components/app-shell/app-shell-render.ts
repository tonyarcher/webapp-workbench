import styles from './app-shell.css?inline';
import { adminSection, removeAdminGrant, submitAdminGrant } from './app-shell-admin';

export function createShellRoot(shell: HTMLElement): ShadowRoot {
    const root = shell.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = styles;
    root.appendChild(style);
    const container = document.createElement('div');
    container.className = 'container';
    root.appendChild(container);
    return root;
}

export function renderShell(shell: any): void {
    const container = shell.root.querySelector('.container') as HTMLDivElement;
    container.replaceChildren();
    const header = document.createElement('header');
    header.className = 'bar';
    const h1 = document.createElement('h1');
    h1.className = 'brand';
    const brandBtn = document.createElement('button');
    brandBtn.className = 'brand-btn';
    brandBtn.textContent = 'Accounts';
    brandBtn.setAttribute('aria-label', 'Go to main Accounts page');
    brandBtn.addEventListener('click', () => shell.onBrandClick());
    h1.appendChild(brandBtn);
    const status = document.createElement('p');
    status.className = 'status';
    status.textContent = `API: ${shell.apiLabel()}`;
    header.append(h1, status);

    const main = document.createElement('main');
    main.className = 'main';
    main.appendChild(body(shell));

    container.append(header, main);
}

function body(shell: any): HTMLElement {
    if (shell.view === 'loading') {
        const p = document.createElement('p');
        p.className = 'lead';
        p.textContent = 'Loading…';
        return p;
    }
    if (shell.view === 'totp') return totpBody(shell);
    if (shell.view === 'enroll') return enrollBody(shell);
    if (shell.view === 'backups') return backupsBody(shell);
    if (shell.view === 'home') return homeBody(shell);
    return loginBody(shell);
}

function totpBody(shell: any): HTMLElement {
    const p = document.createElement('p');
    p.className = 'lead';
    p.textContent = 'Enter your authenticator or backup code.';
    const form = document.createElement('uw-totp-form') as any;
    form.error = shell.error;
    form.busy = shell.busy;
    form.addEventListener('totp-submit', (e: Event) => shell.onTotpLogin(e));
    const wrap = document.createElement('div');
    wrap.append(p, form);
    return wrap;
}

function loginBody(shell: any): HTMLElement {
    const form = document.createElement('uw-login-form') as any;
    form.mode = shell.mode;
    form.error = shell.error;
    form.busy = shell.busy;
    form.fediverseOn = shell.fediverseOn === true;
    form.addEventListener('account-submit', (e: Event) => shell.onSubmit(e));
    form.addEventListener('account-mode', (e: Event) => shell.onMode(e));
    form.addEventListener('fediverse-submit', (e: Event) => shell.onFediverse(e));

    const switchP = document.createElement('p');
    switchP.className = 'switch';
    const passkeyBtn = document.createElement('button');
    passkeyBtn.className = 'logout';
    passkeyBtn.type = 'button';
    passkeyBtn.disabled = shell.busy;
    passkeyBtn.textContent = 'Sign in with passkey';
    passkeyBtn.addEventListener('click', () => shell.onPasskeyLogin());
    switchP.appendChild(passkeyBtn);

    const wrap = document.createElement('div');
    wrap.append(form, switchP);
    return wrap;
}

function homeBody(shell: any): HTMLElement {
    const p = document.createElement('p');
    p.className = 'lead';
    p.textContent = `Signed in as ${shell.username}`;
    const status = document.createElement('p');
    status.className = 'status';
    status.textContent = `Authenticator: ${shell.totpOn ? 'on' : 'off'} · Passkeys: ${shell.passkeyCount}`;
    const wrap = document.createElement('div');
    wrap.append(p, status);
    if (!shell.totpOn) {
        const enrollBtn = document.createElement('button');
        enrollBtn.className = 'logout';
        enrollBtn.type = 'button';
        enrollBtn.textContent = 'Add authenticator';
        enrollBtn.addEventListener('click', () => shell.onEnroll());
        wrap.appendChild(enrollBtn);
    }
    const addPasskeyBtn = document.createElement('button');
    addPasskeyBtn.className = 'logout';
    addPasskeyBtn.type = 'button';
    addPasskeyBtn.disabled = shell.busy;
    addPasskeyBtn.textContent = 'Add passkey';
    addPasskeyBtn.addEventListener('click', () => shell.onAddPasskey());
    const logoutBtn = document.createElement('button');
    logoutBtn.className = 'logout';
    logoutBtn.type = 'button';
    logoutBtn.textContent = 'Sign out';
    logoutBtn.addEventListener('click', () => shell.onLogout());
    wrap.append(addPasskeyBtn, logoutBtn);
    if (shell.error) {
        const err = document.createElement('p');
        err.className = 'lead';
        err.textContent = shell.error;
        wrap.appendChild(err);
    }
    if (shell.isAdmin) {
        const onAdd = (username: string, app: string, role: string): void => {
            const signal = shell.abort?.signal;
            if (signal) void submitAdminGrant(shell, username, app, role, signal).catch(() => {});
        };
        const onRemove = (id: string): void => {
            const signal = shell.abort?.signal;
            if (signal) void removeAdminGrant(shell, id, signal).catch(() => {});
        };
        wrap.appendChild(adminSection(shell.adminGrants, shell.adminError, onAdd, onRemove));
    }
    return wrap;
}

function enrollBody(shell: any): HTMLElement {
    const p1 = document.createElement('p');
    p1.className = 'lead';
    p1.textContent = 'Scan or enter this secret in your authenticator app.';
    const secret = document.createElement('p');
    secret.className = 'secret';
    secret.textContent = shell.enrollSecret;
    const status = document.createElement('p');
    status.className = 'status';
    status.textContent = shell.enrollOtpauth;
    const form = document.createElement('uw-totp-form') as any;
    form.submitLabel = 'Confirm';
    form.error = shell.error;
    form.busy = shell.busy;
    form.addEventListener('totp-submit', (e: Event) => shell.onTotpConfirm(e));
    const wrap = document.createElement('div');
    wrap.append(p1, secret, status, form);
    return wrap;
}

function backupsBody(shell: any): HTMLElement {
    const p = document.createElement('p');
    p.className = 'lead';
    p.textContent = 'Save these backup codes. They will not be shown again.';
    const ul = document.createElement('ul');
    ul.className = 'codes';
    for (const c of shell.backupCodes) {
        const li = document.createElement('li');
        li.textContent = c;
        ul.appendChild(li);
    }
    const doneBtn = document.createElement('button');
    doneBtn.className = 'logout';
    doneBtn.type = 'button';
    doneBtn.textContent = 'Done';
    doneBtn.addEventListener('click', () => {
        shell.view = 'home';
        shell.render();
    });
    const wrap = document.createElement('div');
    wrap.append(p, ul, doneBtn);
    return wrap;
}
