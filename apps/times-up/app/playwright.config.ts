import { defineConfig } from '@playwright/test';

const DEFAULT_WORKERS = 4;

export default defineConfig({
    testDir: './e2e',
    timeout: 30000,
    fullyParallel: true,
    retries: 0,
    // Default cap: the scroll-budget spec measures long tasks, which
    // false-fail when 11 workers oversubscribe the machine.
    workers: Number(process.env['PLAYWRIGHT_WORKERS'] ?? DEFAULT_WORKERS),
    reporter: 'list',
    use: {
        baseURL: 'http://localhost:5202',
        headless: true,
        launchOptions: { args: ['--disable-gpu'] },
        trace: 'retain-on-failure',
    },
    webServer: {
        command: 'npm run dev -- --port 5202 --strictPort',
        url: 'http://localhost:5202',
        reuseExistingServer: true,
        timeout: 60000,
    },
});
