import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
};

function gitBuildNumber(): string {
    try {
        return execSync('git rev-list --count HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
        return '0';
    }
}
export default defineConfig({
    base: process.env['APP_BASE_PATH'] ?? '/',
    define: {
        __BUILD_NUMBER__: JSON.stringify(gitBuildNumber()),
        __APP_VERSION__: JSON.stringify(version),
        __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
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
