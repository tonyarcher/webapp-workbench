import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './e2e',
    timeout: 30000,
    fullyParallel: true,
    retries: 0,
    ...(process.env['PLAYWRIGHT_WORKERS'] ? { workers: Number(process.env['PLAYWRIGHT_WORKERS']) } : {}),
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
