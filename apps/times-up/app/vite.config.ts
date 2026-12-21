import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
};

function gitCommit(): string {
    try {
        return execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
        return 'unknown';
    }
}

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
        __APP_VERSION__: JSON.stringify(version),
        __APP_COMMIT__: JSON.stringify(gitCommit()),
        __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    },
    base: process.env.APP_BASE_PATH ?? '/',
    build: {
        target: 'es2022',
        // ES2022 targets support modulepreload; drop Vite's polyfill.
        modulePreload: { polyfill: false },
    },
    server: {
        proxy: {
            '/api': {
                target: 'http://localhost:3001',
                rewrite: (path) => path.replace(/^\/api/, ''),
            },
            '/user-api': {
                target: 'http://localhost:3004',
                rewrite: (path) => path.replace(/^\/user-api/, ''),
            },
        },
    },
});
