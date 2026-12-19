#!/usr/bin/env node
/**
 * Measure a user-api image's boot, split into pre-Spring and Spring phases.
 *
 * Runs a second container beside the live one, so prod is never restarted. Timing
 * is taken from the container's own StartedAt to the `ready` line's timestamp;
 * `ready` also carries Spring's own duration_ms, and the difference is the
 * pre-Spring window.
 *
 * A network probe is useless here: the published port lands on the DAEMON's host,
 * so 127.0.0.1 from this machine is not prod. Three earlier runs of a health
 * check reported healthy boots as failures for exactly that reason.
 *
 * Run: node tools/measure_boot.ts [image] [runs]
 */

import { spawnSync } from 'node:child_process';

const NET = 'deploy_workbench';
const PROBE = 'bootmeasure';
const PORT = '13000';
const DEFAULT_IMAGE = 'deploy-user-api';
const DEFAULT_RUNS = 3;

const DOCKER_TIMEOUT_MS = 600_000;
const MAX_BUFFER_BYTES = 67_108_864;
const EXIT_NO_DOCKER_HOST = 1;
const EXIT_NO_RUNS = 2;
const READY_WAIT_MS = 180_000;
const POLL_INTERVAL_MS = 1000;
const BETWEEN_RUNS_MS = 2000;
const INT32_BYTES = 4;
const DECIMAL_RADIX = 10;
const MEDIAN_DIVISOR = 2;
const END_WIDTH = 7;
const SPRING_WIDTH = 6;
const READY_PATTERN = /"ts":"([^"]+)".*"msg":"ready".*"duration_ms":(\d+)/;

const ENV = {
    SPRING_PROFILES_ACTIVE: 'prod',
    LOG_LEVEL: 'info',
    PORT: '3000',
    SERVICE: 'user-api',
    OAUTH_ISSUER: 'http://localhost/user-api',
    WEBAUTHN_RP_ID: 'localhost',
    WEBAUTHN_ORIGINS: 'http://localhost,http://127.0.0.1',
};

interface DockerResult {
    code: number;
    stdout: string;
    stderr: string;
}

interface BootTiming {
    total: number;
    spring: number;
}

function run(...args: string[]): DockerResult {
    const result = spawnSync('docker', args, {
        encoding: 'utf8',
        timeout: DOCKER_TIMEOUT_MS,
        maxBuffer: MAX_BUFFER_BYTES,
    });
    if (result.error) {
        throw result.error;
    }
    const outcome: DockerResult = {
        code: result.status ?? 1,
        stdout: result.stdout ?? '',
        stderr: result.stderr ?? '',
    };
    return outcome;
}

function sleep(ms: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(INT32_BYTES)), 0, 0, ms);
}

function dbUrl(): string {
    const env = run('inspect', 'deploy-postgres-1', '--format', '{{range .Config.Env}}{{println .}}{{end}}').stdout;
    let user = 'postgres';
    let password = 'postgres';
    for (const line of env.split(/\r?\n/)) {
        if (line.startsWith('POSTGRES_USER=')) {
            user = line.slice('POSTGRES_USER='.length);
        }
        if (line.startsWith('POSTGRES_PASSWORD=')) {
            password = line.slice('POSTGRES_PASSWORD='.length);
        }
    }
    const url = `postgres://${user}:${password}@postgres:5432/users`;
    return url;
}

function parseRuns(raw: string | undefined): number {
    if (raw === undefined) {
        return DEFAULT_RUNS;
    }
    if (!/^[+-]?\d+$/.test(raw)) {
        throw new Error(`invalid literal for int() with base 10: '${raw}'`);
    }
    return Number.parseInt(raw, DECIMAL_RADIX);
}

function formatFixed(value: number, width: number): string {
    const text = String(Math.round(value));
    return text.padStart(width);
}

function startProbe(image: string): string {
    const args: string[] = ['run', '-d', '--name', PROBE, '--network', NET];
    const containerEnv = { ...ENV, DATABASE_URL: dbUrl() };
    for (const [key, value] of Object.entries(containerEnv)) {
        args.push('-e', `${key}=${value}`);
    }
    args.push('-p', `${PORT}:3000`, image);
    run(...args);
    const started = run('inspect', PROBE, '--format', '{{.State.StartedAt}}').stdout.trim();
    return started;
}

function waitForReady(): RegExpExecArray | null {
    const deadline = Date.now() + READY_WAIT_MS;
    while (Date.now() < deadline) {
        const found = READY_PATTERN.exec(run('logs', PROBE).stdout);
        if (found) {
            return found;
        }
        const status = run('inspect', PROBE, '--format', '{{.State.Status}}').stdout.trim();
        if (status === 'exited') {
            return null;
        }
        sleep(POLL_INTERVAL_MS);
    }
    return null;
}

function logTiming(attempt: number, started: string, found: RegExpExecArray): BootTiming {
    const readyTs = found[1] ?? '';
    const springMs = Number.parseInt(found[2] ?? '', DECIMAL_RADIX);
    const total = Date.parse(readyTs) - Date.parse(started);
    console.log(
        `    run ${attempt}: end-to-end ${formatFixed(total, END_WIDTH)}ms  ` +
            `spring ${String(springMs).padStart(SPRING_WIDTH)}ms  ` +
            `pre-spring ${formatFixed(total - springMs, END_WIDTH)}ms`,
    );
    const timing: BootTiming = { total, spring: springMs };
    return timing;
}

function runOnce(image: string, attempt: number): BootTiming | null {
    run('rm', '-f', PROBE);
    const started = startProbe(image);
    const found = waitForReady();
    if (!found) {
        console.log(`    run ${attempt}: no ready line`);
        run('rm', '-f', PROBE);
        return null;
    }
    const timing = logTiming(attempt, started, found);
    run('rm', '-f', PROBE);
    sleep(BETWEEN_RUNS_MS);
    return timing;
}

function measure(image: string, runs: number): BootTiming[] {
    const results: BootTiming[] = [];
    for (let attempt = 1; attempt <= runs; attempt++) {
        const timing = runOnce(image, attempt);
        if (timing) {
            results.push(timing);
        }
    }
    return results;
}

function sortedValues(results: BootTiming[], pick: (timing: BootTiming) => number): number[] {
    const values = results.map(pick);
    values.sort((a, b) => a - b);
    return values;
}

function printSummary(results: BootTiming[]): void {
    const totals = sortedValues(results, (timing) => timing.total);
    const springs = sortedValues(results, (timing) => timing.spring);
    const pres = sortedValues(results, (timing) => timing.total - timing.spring);
    const median = Math.floor(totals.length / MEDIAN_DIVISOR);
    console.log();
    console.log(`  end-to-end  best=${Math.round(totals[0] ?? 0)}ms  median=${Math.round(totals[median] ?? 0)}ms`);
    console.log(`  spring      best=${Math.round(springs[0] ?? 0)}ms  median=${Math.round(springs[median] ?? 0)}ms`);
    console.log(`  pre-spring  best=${Math.round(pres[0] ?? 0)}ms  median=${Math.round(pres[median] ?? 0)}ms`);
}

function main(): number {
    if (!process.env.DOCKER_HOST) {
        console.error('DOCKER_HOST is not set');
        return EXIT_NO_DOCKER_HOST;
    }
    const image = process.argv[2] ?? DEFAULT_IMAGE;
    const runs = parseRuns(process.argv[3]);

    console.log(`=== ${image} ===`);
    const results = measure(image, runs);
    if (results.length === 0) {
        console.log('  no successful runs');
        return EXIT_NO_RUNS;
    }
    printSummary(results);
    return 0;
}

process.exit(main());
