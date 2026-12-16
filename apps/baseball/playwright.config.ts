import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './e2e',
    timeout: 30000,
    fullyParallel: true,
    retries: 0,
    ...(process.env['PLAYWRIGHT_WORKERS'] ? { workers: Number(process.env['PLAYWRIGHT_WORKERS']) } : {}),
    reporter: 'list',
    use: {
        baseURL: 'http://localhost:5199',
        headless: true,
        launchOptions: { args: ['--disable-gpu'] },
        // No trace screenshots: screencast frames are written per page and
        // read back on context close, which intermittently ENOENTs under
        // load (watch-game). The DOM/network trace is kept for failures.
        trace: { mode: 'retain-on-failure', screenshots: false },
    },
    webServer: {
        command: 'npm run dev -- --port 5199 --strictPort',
        url: 'http://localhost:5199',
        reuseExistingServer: true,
        timeout: 60000,
    },
});
