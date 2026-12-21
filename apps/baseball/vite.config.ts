import { defineConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
};

// https://vite.dev/config/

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
        // ES2022 targets support modulepreload; drop Vite's polyfill.
        modulePreload: { polyfill: false },
    },
    test: {
        include: ['src/**/*.test.ts'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'html'],
            include: ['src/**/*.ts'],
            thresholds: {
                lines: 80,
                functions: 80,
                branches: 80,
                statements: 80,
            },
        },
    },
});
