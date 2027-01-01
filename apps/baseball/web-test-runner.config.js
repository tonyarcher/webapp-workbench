import { playwrightLauncher } from '@web/test-runner-playwright';
import { esbuildPlugin } from '@web/dev-server-esbuild';
import fs from 'fs';
import path from 'path';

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
    port: 8001,
    files: 'test/**/*.test.ts',
    nodeResolve: true,
    plugins: [inlineCssPlugin(), esbuildPlugin({ ts: true, target: 'auto', tsconfig: './tsconfig.json' })],
    browsers: [playwrightLauncher({ product: 'chromium', launchOptions: { channel: 'chrome' } })],
    coverageConfig: {
        report: true,
        reportDir: 'coverage',
        threshold: {
            statements: 85,
            branches: 85,
            functions: 85,
            lines: 85,
        },
    },
};
