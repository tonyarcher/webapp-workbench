import { defineConfig } from 'vitest/config';

export default defineConfig({
    define: {
        __BUILD_NUMBER__: JSON.stringify('0'),
    },
    test: {
        environment: 'node',
        include: ['src/**/*.test.ts'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'html'],
            include: ['src/**/*.ts'],
            thresholds: {
                lines: 90,
                functions: 90,
                branches: 90,
                statements: 90,
            },
        },
    },
});
