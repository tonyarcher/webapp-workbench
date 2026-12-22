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
                lines: 85,
                functions: 85,
                branches: 85,
                statements: 80,
            },
        },
    },
});
