import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

/** A dummy-author watch page: TikTok resolves it to the real clip. */
const TIKTOK_PAGE = '/@x/video/';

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
    // The gateway proxies this path in deploy (see S3_META_PROXY in
    // buildSrc/src/main/kotlin/S3Support.kt); mirror it in dev so slide
    // metadata renders locally. TikTok serves the watch page to a plain
    // request, only without CORS.
    server: {
        proxy: {
            '/meta/': {
                target: 'https://www.tiktok.com',
                changeOrigin: true,
                headers: { Referer: 'https://www.tiktok.com/' },
                rewrite: (path) => `${TIKTOK_PAGE}${path.slice('/meta/'.length)}`,
            },
        },
    },
    build: {
        target: 'es2022',
        // No sourcemaps in the published bundle: nothing consumes them, and
        // `true` embeds full source in the object store.
        sourcemap: false,
        // ES2022 targets support modulepreload; drop Vite's polyfill.
        modulePreload: { polyfill: false },
    },
});
