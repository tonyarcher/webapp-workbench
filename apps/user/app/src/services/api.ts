export const USER_API_PREFIX = '/user-api';

export const API_VERSION_HEADERS: Record<string, string> = { 'X-Api-Version': '1' };

export function healthzUrl(): string {
    return `${USER_API_PREFIX}/healthz`;
}

export function csrfUrl(): string {
    return `${USER_API_PREFIX}/csrf`;
}

export function meUrl(): string {
    return `${USER_API_PREFIX}/me`;
}

export function registerUrl(): string {
    return `${USER_API_PREFIX}/register`;
}

export function loginUrl(): string {
    return `${USER_API_PREFIX}/login`;
}

export function logoutUrl(): string {
    return `${USER_API_PREFIX}/logout`;
}

export function loginTotpUrl(): string {
    return `${USER_API_PREFIX}/login/totp`;
}

export function totpBeginUrl(): string {
    return `${USER_API_PREFIX}/totp/begin`;
}

export function totpConfirmUrl(): string {
    return `${USER_API_PREFIX}/totp/confirm`;
}

export function passkeyRegisterBeginUrl(): string {
    return `${USER_API_PREFIX}/passkey/register/begin`;
}

export function passkeyRegisterFinishUrl(): string {
    return `${USER_API_PREFIX}/passkey/register/finish`;
}

export function passkeyLoginBeginUrl(): string {
    return `${USER_API_PREFIX}/passkey/login/begin`;
}

export function passkeyLoginFinishUrl(): string {
    return `${USER_API_PREFIX}/passkey/login/finish`;
}

export function fediverseConfigUrl(): string {
    return `${USER_API_PREFIX}/external/fediverse/config`;
}

export function fediverseStartUrl(): string {
    return `${USER_API_PREFIX}/external/fediverse/start`;
}

export function readFediverseConfig(body: unknown): boolean {
    if (typeof body !== 'object' || body === null || !('enabled' in body)) return false;
    return body.enabled === true;
}

export function readFediverseStart(body: unknown): string | null {
    if (typeof body !== 'object' || body === null || !('authorizeUrl' in body)) return null;
    const url = body.authorizeUrl;
    return typeof url === 'string' && url.length > 0 ? url : null;
}

/**
 * The authorize URL the API returned, only if it is safe to follow. The API
 * builds it from a validated instance host, but the browser is the last line
 * of defence: https always, http only to loopback (dev). Anything else —
 * including a relative path, which would keep the user on this site — is
 * refused.
 */
export function safeAuthorizeUrl(raw: string | null): string | null {
    if (raw === null || raw === '') return null;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return null;
    }
    if (url.protocol === 'https:') return raw;
    if (
        url.protocol === 'http:' &&
        (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')
    ) {
        return raw;
    }
    return null;
}

export function isHealthOk(body: unknown): boolean {
    if (typeof body !== 'object' || body === null || !('ok' in body)) return false;
    return body.ok === true;
}

export function readCsrf(body: unknown): string | null {
    if (typeof body !== 'object' || body === null || !('csrf' in body)) return null;
    return typeof body.csrf === 'string' && body.csrf.length > 0 ? body.csrf : null;
}

export function readMe(
    body: unknown,
): { id: string; username: string; totpEnabled: boolean; passkeyCount: number } | null {
    if (typeof body !== 'object' || body === null) return null;
    if (!('id' in body) || !('username' in body)) return null;
    if (typeof body.id !== 'string' || typeof body.username !== 'string') return null;
    const totpEnabled = 'totpEnabled' in body && body.totpEnabled === true;
    const passkeyCount = 'passkeyCount' in body && typeof body.passkeyCount === 'number' ? body.passkeyCount : 0;
    return { id: body.id, username: body.username, totpEnabled, passkeyCount };
}

export function appAccessUrl(app: string): string {
    return `${USER_API_PREFIX}/me/access?app=${encodeURIComponent(app)}`;
}

export function adminAppAccessUrl(): string {
    return `${USER_API_PREFIX}/admin/app-access`;
}

export function readAppAccess(body: unknown): { app: string; role: string } | null {
    if (typeof body !== 'object' || body === null) return null;
    if (!('app' in body) || !('role' in body)) return null;
    if (typeof body.app !== 'string' || typeof body.role !== 'string') return null;
    return { app: body.app, role: body.role };
}

export function readAdminGrants(
    body: unknown,
): Array<{ id: string; username: string; app: string; role: string }> | null {
    if (!Array.isArray(body)) return null;
    const grants: Array<{ id: string; username: string; app: string; role: string }> = [];
    for (const item of body) {
        if (typeof item !== 'object' || item === null) return null;
        if (!('id' in item) || !('username' in item) || !('app' in item) || !('role' in item)) return null;
        const { id, username, app, role } = item;
        if (typeof id !== 'string' || typeof username !== 'string') return null;
        if (typeof app !== 'string' || typeof role !== 'string') return null;
        grants.push({ id, username, app, role });
    }
    return grants;
}

export function readPasskeyBegin(body: unknown): { requestId: string; options: unknown } | null {
    if (typeof body !== 'object' || body === null) return null;
    if (!('requestId' in body) || !('options' in body)) return null;
    if (typeof body.requestId !== 'string') return null;
    return { requestId: body.requestId, options: body.options };
}

export function totpRequired(body: unknown): boolean {
    if (typeof body !== 'object' || body === null || !('totpRequired' in body)) return false;
    return body.totpRequired === true;
}

export function readTotpBegin(body: unknown): { secret: string; otpauth: string } | null {
    if (typeof body !== 'object' || body === null) return null;
    if (!('secret' in body) || !('otpauth' in body)) return null;
    if (typeof body.secret !== 'string' || typeof body.otpauth !== 'string') return null;
    return { secret: body.secret, otpauth: body.otpauth };
}

export function readBackupCodes(body: unknown): string[] | null {
    if (typeof body !== 'object' || body === null || !('backupCodes' in body)) return null;
    const codes = body.backupCodes;
    if (!Array.isArray(codes) || !codes.every((c) => typeof c === 'string')) return null;
    return codes;
}

/**
 * True when a body is the API's CSRF rejection.
 *
 * The token is a cookie plus a header. `wb_csrf` expires after 12h, but a tab
 * that stays open keeps the token it read at boot, so the pair can drift apart
 * and the next POST is rejected before it reaches a handler. Callers use this
 * to tell that rejection from an ordinary failure and refresh the pair.
 */
export function isCsrfError(body: unknown): boolean {
    if (typeof body !== 'object' || body === null || !('err' in body)) return false;
    const err = body.err;
    if (typeof err !== 'object' || err === null || !('type' in err)) return false;
    return err.type === 'csrf';
}

export function readErr(body: unknown): string {
    if (typeof body !== 'object' || body === null || !('err' in body)) return 'request failed';
    const err = body.err;
    if (typeof err !== 'object' || err === null || !('message' in err)) return 'request failed';
    return typeof err.message === 'string' ? err.message : 'request failed';
}
