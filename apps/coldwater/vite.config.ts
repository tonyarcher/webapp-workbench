import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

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
    base: process.env['APP_BASE_PATH'] ?? '/',
    build: {
        target: 'es2022',
        sourcemap: false,
        // ES2022 targets support modulepreload; drop Vite's polyfill.
        modulePreload: { polyfill: false },
    },
});
