import { playwrightLauncher } from '@web/test-runner-playwright';
import { esbuildPlugin } from '@web/dev-server-esbuild';
import fs from 'fs';
import path from 'path';

// The components import CSS with `?inline`; serve each stylesheet as a JS
// default export, the way Vite does for the production build.
function inlineCssPlugin() {
    return {
        name: 'inline-css-plugin',
        transform(context) {
            const cleanPath = context.path.split('?')[0];
            if (context.path.includes('?inline') || cleanPath.endsWith('.css')) {
                const filePath = path.resolve(process.cwd(), cleanPath.replace(/^\//, ''));
                if (fs.existsSync(filePath)) {
                    const cssContent = fs.readFileSync(filePath, 'utf-8');
                    return {
                        body: `export default ${JSON.stringify(cssContent)};`,
                        headers: { 'content-type': 'application/javascript; charset=utf-8' },
                    };
                }
            }
        },
    };
}

export default {
    browserStartTimeout: 120_000,
    testsStartTimeout: 60_000,
    concurrency: 1,
    port: 8003,
    files: 'test/**/*.test.ts',
    nodeResolve: true,
    testsFinishTimeout: 30_000,
    plugins: [inlineCssPlugin(), esbuildPlugin({ ts: true, target: 'auto', tsconfig: './tsconfig.json' })],
    // Use installed Chrome; avoid Playwright browser downloads.
    browsers: [playwrightLauncher({ product: 'chromium', launchOptions: { channel: 'chrome' } })],
    coverageConfig: {
        report: true,
        reportDir: 'coverage',
        // Services and db modules are covered by scripts/*-smoke.ts. This gate
        // measures the component layer that the vanilla conversion owns.
        include: ['src/web-components/**/*.ts'],
        exclude: ['**/__wds-outside-root__/**'],
        // Baseline for the newly converted component layer. Raise toward the
        // repo's 80% floor as the remaining interaction paths gain tests.
        threshold: {
            statements: 80,
            branches: 82,
            functions: 70,
            lines: 80,
        },
    },
};
