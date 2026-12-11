# Schema-docs runner: tbls extracts each database, run.py renders and publishes.
# tbls is copied out of its pinned upstream image (single Go binary, no JVM);
# the entrypoint is the stdlib-only Python runner. Build context is the repo
# root, like every other deploy image.

# Debian base, not Alpine: tbls links glibc (its sqlite3 driver), so the
# binary cannot exec on musl.
FROM python:3.13-slim
COPY --from=ghcr.io/k1low/tbls:v1.97.0 /usr/bin/tbls /usr/local/bin/tbls
COPY deploy/schema-docs/run.py deploy/schema-docs/render.py deploy/schema-docs/graphview.py deploy/schema-docs/graph.js /app/
WORKDIR /app
ENTRYPOINT ["python3", "run.py"]
