"""Step execution for the pre-push gate (tools/pre_push.py drives it).

Owns the subprocess runner, the bounded chain pool, and the sequential
prefix runner so pre_push.py stays under the line ceiling. Imported by
pre_push.py both as a script and as tools.pre_push (tests).
"""

from __future__ import annotations

import os
import pathlib
import shutil
import subprocess
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor, as_completed


def run(argv: list[str], cwd: pathlib.Path, env: dict[str, str] | None = None) -> int:
    """Run argv, streaming output, returning the exit code."""
    resolved = shutil.which(argv[0])
    if resolved is None:
        print(f"pre-push: {argv[0]} not on PATH, cannot gate on it")
        return 1
    merged = os.environ.copy()
    if env:
        merged.update(env)
    proc = subprocess.run([resolved, *argv[1:]], cwd=cwd, env=merged, check=False)
    return proc.returncode


# Bounded pool: gate steps are CPU+IO heavy on this box.
PARALLEL_WORKERS = 4

Step = tuple[str, list[str], pathlib.Path, dict[str, str] | None]
StepRunner = Callable[[list[str], pathlib.Path, dict[str, str] | None], int]


def _run_chain(
    chain: list[Step], runner: StepRunner, failed: threading.Event
) -> tuple[tuple[int, str] | None, list[tuple[str, float]]]:
    """Run one chain sequentially, stopping at its first failure.

    Steps inside a chain share outputs and must never race each other;
    parallelism lives between chains, never within one.
    """
    durations: list[tuple[str, float]] = []
    for step_idx, (label, argv, cwd, env) in enumerate(chain):
        if failed.is_set():
            break
        print(f"pre-push: {label}", flush=True)
        started = time.monotonic()
        rc = runner(argv, cwd, env)
        elapsed = time.monotonic() - started
        print(f"pre-push: {label} ({elapsed:.1f}s, exit {rc})", flush=True)
        durations.append((label, elapsed))
        if rc != 0:
            failed.set()
            return (step_idx, label), durations
    return None, durations


def run_steps_parallel(
    chains: list[list[Step]], runner: StepRunner = run, workers: int = PARALLEL_WORKERS
) -> str | None:
    """Run independent chains concurrently; return the first failing label.

    Pending chains cancel on failure; running chains drain before reporting.
    """
    if not chains:
        return None
    failed = threading.Event()
    candidates: list[tuple[int, int, str]] = []
    durations: list[tuple[str, float]] = []
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = {
            pool.submit(_run_chain, chain, runner, failed): idx
            for idx, chain in enumerate(chains)
        }
        for future in as_completed(futures):
            if future.cancelled():
                continue
            failure, chain_durations = future.result()
            durations.extend(chain_durations)
            if failure is not None:
                candidates.append((futures[future], failure[0], failure[1]))
                for pending in futures:
                    pending.cancel()
    if durations:
        print("pre-push: parallel steps fastest first:")
        for label, elapsed in sorted(durations, key=lambda item: item[1]):
            print(f"pre-push:   {label} ({elapsed:.1f}s)")
    if not candidates:
        return None
    candidates.sort()
    return candidates[0][2]


def execute_steps(
    steps: list[Step], chains: list[list[Step]], runner: StepRunner = run
) -> int:
    """Run gated steps in order: sequential prefix, then the parallel tail."""
    total_started = time.monotonic()
    for label, argv, cwd, env in steps:
        print(f"pre-push: {label}", flush=True)
        started = time.monotonic()
        rc = runner(argv, cwd, env)
        print(
            f"pre-push: {label} ({time.monotonic() - started:.1f}s, exit {rc})",
            flush=True,
        )
        if rc != 0:
            print(f"pre-push: FAILED: {label}")
            print("pre-push: fix it, or bypass once with `git push --no-verify`")
            return 1
    failed = run_steps_parallel(chains, runner=runner)
    if failed is not None:
        print(f"pre-push: FAILED: {failed}")
        print("pre-push: fix it, or bypass once with `git push --no-verify`")
        return 1
    print(f"pre-push: total {time.monotonic() - total_started:.1f}s")
    print("pre-push: all gates passed")
    return 0
