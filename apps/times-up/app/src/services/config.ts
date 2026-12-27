/**
 * Runtime configuration for the reader.
 *
 * The document carries a `<script type="application/json" id="app-config">`
 * block naming the API origin and the identity origin. The same-origin gateway
 * deploy ships it empty (empty = same origin); the asset-origin publish renders
 * the app's real origins into it at upload time, so the built `dist/` stays
 * host-independent and no build-time value is required. The entry point reads
 * the block once at boot and hands it to `setAppConfig`.
 */

export { resolveApiBase, resolveIdentityBase } from 'app-config';

/** The JSON shape of the `#app-config` script block. */
export interface AppConfig {
    apiBase: string;
    identityBase: string;
}

/** Parse the `#app-config` block text; missing, malformed, or wrong-typed input yields an empty apiBase. */
export function parseAppConfig(json: string | null | undefined): AppConfig {
    if (!json) return { apiBase: '', identityBase: '' };
    try {
        const parsed: unknown = JSON.parse(json);
        if (parsed !== null && typeof parsed === 'object') {
            const o = parsed as { apiBase?: unknown; identityBase?: unknown };
            return {
                apiBase: typeof o.apiBase === 'string' ? o.apiBase : '',
                identityBase: typeof o.identityBase === 'string' ? o.identityBase : '',
            };
        }
    } catch {
        // Fall through to the empty default.
    }
    return { apiBase: '', identityBase: '' };
}

/** The parsed config for this document, set once at boot by the entry point. */
let current: AppConfig = { apiBase: '', identityBase: '' };

/**
 * Store the runtime config. The entry point owns the DOM read, so
 * `src/services/` stays free of DOM and remains pure and testable.
 */
export function setAppConfig(config: AppConfig): void {
    current = config;
}

/** The runtime config set at boot; the empty defaults until then. */
export function appConfig(): AppConfig {
    return current;
}
