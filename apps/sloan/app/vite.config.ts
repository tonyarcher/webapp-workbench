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
    server: {
        port: 3000,
        proxy: {
            '/api': {
                target: 'http://localhost:3005',
                rewrite: (path) => path.replace(/^\/api/, ''),
            },
            '/user-api': {
                target: 'http://localhost:3004',
                rewrite: (path) => path.replace(/^\/user-api/, ''),
            },
        },
    },
});
