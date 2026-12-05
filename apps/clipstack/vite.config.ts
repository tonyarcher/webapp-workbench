import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

/** The metadata query the deployed gateway sends to TikTok's player items API. */
const TIKTOK_ITEMS = '/player/api/v1/items?aid=1284&app_name=tiktok_web&device_platform=web_pc';

function gitBuildNumber(): string {
    try {
        return execSync('git rev-list --count HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
        return '0';
    }
}
export default defineConfig({
    define: {
        __BUILD_NUMBER__: JSON.stringify(gitBuildNumber()),
    },
    base: './',
    // The gateway proxies this path in deploy (see deploy/nginx/default.conf
    // .template); mirror it in dev so slide metadata renders locally. TikTok
    // still serves the items API to a plain request, only without CORS.
    server: {
        proxy: {
            '/meta/': {
                target: 'https://www.tiktok.com',
                changeOrigin: true,
                headers: { Referer: 'https://www.tiktok.com/' },
                rewrite: (path) => `${TIKTOK_ITEMS}&item_ids=${path.slice('/meta/'.length)}`,
            },
        },
    },
    build: {
        target: 'es2022',
        // No sourcemaps in the published bundle: nothing consumes them, and
        // `true` embeds full source in the object store.
        sourcemap: false,
    },
});
