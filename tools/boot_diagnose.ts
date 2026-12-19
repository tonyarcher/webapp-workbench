#!/usr/bin/env node
/**
 * How much of user-api's boot is class loading, and how much is GC?
 *
 * Answers "is the CPU ours?" for a boot. Loads the real image against a throwaway
 * Postgres on the LOCAL daemon, so the live service is never restarted, and
 * counts the classes the JVM loads plus the total GC pause.
 *
 * Known limitation: the local copy does not reach `ready` -- it fails in
 * AppConfig.dataSource against a database it was not given working credentials
 * for. That does not matter here, because the class-load and GC logs are written
 * as the JVM goes and are read regardless. If you need a boot that completes, use
 * measure_boot.ts against the compose network instead.
 *
 * Run: node tools/boot_diagnose.ts
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const NET = 'bootprof';
const PG = 'bootprof-pg';
const APP = 'bootprof-app';
const IMG = 'deploy-user-api';

const DOCKER_TIMEOUT_MS = 300_000;
const MAX_BUFFER_BYTES = 67_108_864;
const NONZERO_EXIT_CODE = 1;
const INT32_BYTES = 4;
const PG_READY_ATTEMPTS = 60;
const PG_READY_DELAY_MS = 1000;
const SAMPLE_ATTEMPTS = 12;
const SAMPLE_INTERVAL_MS = 5000;
const SAMPLE_STEP_SECONDS = 5;
const ELAPSED_WIDTH = 3;
const STATE_WIDTH = 10;
const LOG_TAIL_LINES = 8;
const REPORT_TAIL_LINES = 6;
const LINE_PREVIEW_CHARS = 150;
const ENDING_CHARS = 40;
const GC_PAUSE_DIGITS = 1;
const GC_PAUSE_PATTERN = /(\d+\.\d+)ms/g;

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
        code: result.status ?? NONZERO_EXIT_CODE,
        stdout: result.stdout ?? '',
        stderr: result.stderr ?? '',
    };
    return outcome;
}

function sleep(ms: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(INT32_BYTES)), 0, 0, ms);
}

function splitLines(text: string): string[] {
    const lines = text ? text.split(/\r\n|\r|\n/) : [];
    if (lines.at(-1) === '') {
        lines.pop();
    }
    return lines;
}

/** Copy a log out of a container. Returns null when it is not there. */
function collect(container: string, remote: string): string | null {
    const local = path.join(REPO, `_boot_${container}_${path.posix.basename(remote)}`);
    if (run('cp', `${container}:${remote}`, local).code !== 0) {
        return null;
    }
    return local;
}

function main(): number {
    delete process.env.DOCKER_HOST;
    delete process.env.DOCKER_CONTEXT;
    run('rm', '-f', APP, PG);
    run('network', 'create', NET);

    run(
        'run',
        '-d',
        '--name',
        PG,
        '--network',
        NET,
        '-e',
        'POSTGRES_PASSWORD=verify',
        '-e',
        'POSTGRES_DB=users',
        'postgres:18-alpine',
    );
    for (let i = 0; i < PG_READY_ATTEMPTS; i++) {
        if (run('exec', PG, 'pg_isready', '-U', 'postgres').code === 0) {
            break;
        }
        sleep(PG_READY_DELAY_MS);
    }
    console.log('postgres ready');

    const args: string[] = [];
    for (const [key, value] of Object.entries(ENV)) {
        args.push('-e', `${key}=${value}`);
    }
    args.push(
        '--network',
        NET,
        IMG,
        'sh',
        '-c',
        'java -Xlog:class+load:file=/tmp/classload.log ' + '-Xlog:gc:file=/tmp/gc.log -jar /app/app.jar',
    );
    run('run', '-d', '--name', APP, ...args);
    console.log('app starting; sampling for 60s\n');

    for (let i = 1; i <= SAMPLE_ATTEMPTS; i++) {
        sleep(SAMPLE_INTERVAL_MS);
        const state = run('inspect', APP, '--format', '{{.State.Status}}').stdout.trim();
        const logs = run('logs', APP).stdout;
        const ready = logs.includes('ready');
        const readySuffix = ready ? '  READY' : '';
        const elapsed = String(i * SAMPLE_STEP_SECONDS).padStart(ELAPSED_WIDTH);
        console.log(`  t+${elapsed}s  ${state.padEnd(STATE_WIDTH)} loglines=${splitLines(logs).length}${readySuffix}`);
        if (ready) {
            break;
        }
    }

    console.log('\n=== the last thing the app said ===');
    const tail = run('logs', '--tail', String(LOG_TAIL_LINES), APP).stdout;
    for (const line of splitLines(tail).slice(-REPORT_TAIL_LINES)) {
        console.log(`  ${line.slice(0, LINE_PREVIEW_CHARS)}`);
    }

    console.log('\n=== was the database ever reached? ===');
    const activities = run(
        'exec',
        PG,
        'psql',
        '-U',
        'postgres',
        '-t',
        '-A',
        '-c',
        'select count(*) from pg_stat_activity;',
    ).stdout.trim();
    console.log(`  connections seen by postgres: ${activities || 'unknown'}`);

    console.log('\n=== class loading (this is the answer) ===');
    let logPath = collect(APP, '/tmp/classload.log');
    if (logPath) {
        const lines = splitLines(readFileSync(logPath, 'utf8'));
        const ours = lines.filter((line) => line.includes(' userapi'));
        const spring = lines.filter((line) => line.includes(' org.springframework'));
        console.log(`  classes loaded total: ${lines.length}`);
        console.log(`    from Spring:      ${spring.length}`);
        console.log(`    from our code:    ${ours.length}`);
        const last = lines.at(-1)?.slice(-ENDING_CHARS) ?? '';
        console.log(`  log ends with: ...${last}`);
        unlinkSync(logPath);
    } else {
        console.log('  no class-load log produced');
    }

    console.log('\n=== GC ===');
    logPath = collect(APP, '/tmp/gc.log');
    if (logPath) {
        const text = readFileSync(logPath, 'utf8');
        const pauses: number[] = [];
        for (const match of text.matchAll(GC_PAUSE_PATTERN)) {
            const duration = match[1];
            if (duration !== undefined) {
                pauses.push(Number.parseFloat(duration));
            }
        }
        const total = pauses.reduce((sum, value) => sum + value, 0);
        console.log(`  GC events: ${pauses.length}`);
        console.log(`  total GC pause: ${total.toFixed(GC_PAUSE_DIGITS)} ms`);
        unlinkSync(logPath);
    } else {
        console.log('  no GC log produced');
    }

    run('rm', '-f', APP, PG);
    run('network', 'rm', NET);
    console.log('\ncleaned up; prod untouched');
    return 0;
}

process.exit(main());
