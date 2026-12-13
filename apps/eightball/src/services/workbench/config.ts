/**
 * Runtime configuration for Eightball (S8), following the Times Up pattern.
 *
 * The document carries a `<script type="application/json" id="app-config">`
 * block. The same-origin gateway deploy ships it with empty values (empty =
 * same origin); the asset-origin publish renders the real identity origin
 * into it at upload time, so the built dist/ stays host-independent. The
 * entry point reads the block once at boot and calls `setAppConfig`.
 */

/** The JSON shape of the `#app-config` script block. */
import type { ThemeSetting } from '../../types';

export interface AppConfig {
    apiBase: string;
    identityBase: string;
}

/** Parse the `#app-config` block text; missing or malformed input yields empty values. */
export function parseAppConfig(json: string | null | undefined): AppConfig {
    if (!json) return { apiBase: '', identityBase: '' };
    try {
        const parsed: unknown = JSON.parse(json);
        if (parsed !== null && typeof parsed === 'object') {
            const record = parsed as { apiBase?: unknown; identityBase?: unknown };
            const config: AppConfig = {
                apiBase: typeof record.apiBase === 'string' ? record.apiBase : '',
                identityBase: typeof record.identityBase === 'string' ? record.identityBase : '',
            };
            return config;
        }
    } catch {
        // Fall through to the empty default.
    }
    return { apiBase: '', identityBase: '' };
}

/**
 * Resolve the identity base: the runtime config block first, then the
 * same-origin `/user-api` default. The asset origin must name it, because
 * the identity service runs on the gateway, so `location.origin` there is
 * not an origin where sign-in can complete.
 */
export function resolveIdentityBase(configIdentityBase: string, origin: string): string {
    return configIdentityBase || `${origin}/user-api`;
}

/** The parsed config for this document, set once at boot by the entry point. */
let current: AppConfig = { apiBase: '', identityBase: '' };

/** Store the runtime config. The entry point owns the DOM read. */
export function setAppConfig(config: AppConfig): void {
    current = config;
}

/** Applies a theme setting to the document root ('system' = OS preference via media query). */
export function applyTheme(theme: ThemeSetting | undefined): void {
    if (typeof document === 'undefined') return;
    if (!theme || theme === 'system') {
        document.documentElement.removeAttribute('data-theme');
        return;
    }
    document.documentElement.setAttribute('data-theme', theme);
}

/** The runtime config set at boot; the empty defaults until then. */
export function appConfig(): AppConfig {
    return current;
}
