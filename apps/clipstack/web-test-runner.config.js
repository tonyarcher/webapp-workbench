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
    port: 8002,
    files: 'test/**/*.test.ts',
    nodeResolve: true,
    testsFinishTimeout: 30_000,
    plugins: [inlineCssPlugin(), esbuildPlugin({ ts: true, target: 'auto', tsconfig: './tsconfig.json' })],
    browsers: [playwrightLauncher({ product: 'chromium', launchOptions: { channel: 'chrome' } })],
    coverageConfig: {
        report: true,
        reportDir: 'coverage',
        // Vite's linked workspace resolves to a WDS outside-root URL that
        // cannot be mapped back to a file for instrumentation. The gate
        // measures clipstack sources only (include, resolved against this
        // package dir): sibling workspaces such as the umbrella launcher
        // carry their own tests, and a ** exclude cannot match them when
        // the checkout path contains a dot segment (picomatch dot rule).
        include: ['src/**'],
        exclude: ['**/__wds-outside-root__/**'],
        threshold: {
            statements: 85,
            branches: 85,
            functions: 85,
            lines: 85,
        },
    },
};
