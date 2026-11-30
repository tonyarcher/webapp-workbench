// @tanstack/query-core reads process.env.NODE_ENV. Vite replaces it in the
// app bundle; the browser test runner needs a small stand-in.
(globalThis as unknown as { process: { env: Record<string, string> } }).process = {
    env: { NODE_ENV: 'test' },
};

// virtual-core's ResizeObserver feedback loop is harmless in a headless test
// canvas but Chrome reports it as an uncaught error.
class NoopResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
}
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = NoopResizeObserver;
