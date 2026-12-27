/**
 * Resolve the API base: the runtime config block first, then a build/dev
 * VITE_API_BASE, then the relative `${baseUrl}api` same-origin default.
 */
export function resolveApiBase(configApiBase: string, viteApiBase: string | undefined, baseUrl: string): string {
    if (configApiBase) return configApiBase;
    if (viteApiBase) return viteApiBase;
    const base = baseUrl ?? '/';
    const root = base.endsWith('/') ? base : `${base}/`;
    return `${root}api`;
}

/**
 * Resolve the identity base: the runtime config block first, then the
 * same-origin /user-api default.
 */
export function resolveIdentityBase(configIdentityBase: string, origin: string): string {
    return configIdentityBase || `${origin}/user-api`;
}

export const API_VERSION_HEADER = 'X-Api-Version';
export const API_VERSION = '1';
