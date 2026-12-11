# Schema-docs runner: document every Postgres database with tbls and publish
# the static site to the object store under one prefix.
#
# Source: tbls (k1LoW/tbls, pinned in the Dockerfile) reads each database's
# catalog and emits JSON. render.py turns that JSON into script-free HTML.
# This script runs tbls once per database, renders the site, and syncs it to
# S3 with a stdlib SigV4 client -- no boto3 in the image. Objects under the
# prefix that the new render did not produce are deleted, so a dropped
# database does not leave a stale page behind.
#
# Modern-replacement note: SchemaSpy's last upstream release is from 2023 and
# ChartDB needs a manual "smart query" import per diagram. tbls is an actively
# maintained single Go binary (https://github.com/k1LoW/tbls) built for CI, so
# the runner needs no JVM and no interactive step.
#
# Run:  docker compose --profile tools run --rm schema-docs     (deploy/ dir)
# Env:  POSTGRES_HOST/PORT/USER/PASSWORD (compose defaults: postgres:5432,
#       rss / rss), SCHEMA_DOCS_DATABASES (comma list; default in compose),
#       S3_BUCKET (required), S3_PREFIX, S3_REGION, S3_ENDPOINT (empty = AWS),
#       S3_ACCESS_KEY/S3_SECRET_KEY (fallback AWS_ACCESS_KEY_ID/SECRET).
# Destructive: deletes stale objects under <S3_PREFIX>/schema-docs/ only.

from __future__ import annotations

import hashlib
import hmac
import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from render import render_site

SERVICE = "schema-docs"
DEFAULT_DATABASES = "times_up,stock,calendar,radio,silo,fitness,users,gitea"


@dataclass(frozen=True)
class Config:
    """Everything one run needs, resolved from the environment once."""

    databases: list[str]
    pg_host: str
    pg_port: str
    pg_user: str
    pg_password: str
    s3_bucket: str
    s3_prefix: str
    s3_region: str
    s3_endpoint: str
    s3_access_key: str
    s3_secret_key: str


def log(level: str, msg: str, **fields: object) -> None:
    """Emit one JSON log line on stdout (the tail/gateway contract)."""
    record = {
        "ts": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
        "level": level,
        "msg": msg,
        "service": SERVICE,
        **fields,
    }
    print(json.dumps(record), flush=True)


def load_config() -> Config:
    """Read the run configuration from the environment; fail without a bucket."""
    bucket = os.environ.get("S3_BUCKET", "").strip()
    if not bucket:
        raise SystemExit(
            "S3_BUCKET is required: schema docs publish to the object store"
        )
    prefix = os.environ.get("S3_PREFIX", "").strip().strip("/")
    site_prefix = f"{prefix}/schema-docs" if prefix else "schema-docs"
    databases = [
        name.strip()
        for name in os.environ.get("SCHEMA_DOCS_DATABASES", DEFAULT_DATABASES).split(
            ","
        )
        if name.strip()
    ]
    return Config(
        databases=databases,
        pg_host=os.environ.get("POSTGRES_HOST", "postgres"),
        pg_port=os.environ.get("POSTGRES_PORT", "5432"),
        pg_user=os.environ.get("POSTGRES_USER", "rss"),
        pg_password=os.environ.get("POSTGRES_PASSWORD", "rss"),
        s3_bucket=bucket,
        s3_prefix=site_prefix,
        s3_region=os.environ.get("S3_REGION", "us-east-1") or "us-east-1",
        s3_endpoint=os.environ.get("S3_ENDPOINT", "").strip().rstrip("/"),
        s3_access_key=os.environ.get("S3_ACCESS_KEY")
        or os.environ.get("AWS_ACCESS_KEY_ID", ""),
        s3_secret_key=os.environ.get("S3_SECRET_KEY")
        or os.environ.get("AWS_SECRET_ACCESS_KEY", ""),
    )


def dsn(config: Config, database: str) -> str:
    """The tbls Postgres DSN (password-free; it travels in PGPASSWORD below)."""
    user = urllib.parse.quote(config.pg_user, safe="")
    host = urllib.parse.quote(config.pg_host, safe="")
    return f"postgres://{user}@{host}:{config.pg_port}/{database}?sslmode=disable"


def redact(text: str, secret: str) -> str:
    """Blank one secret (raw or URL-quoted) out of any text bound for a log."""
    if not secret:
        return text
    quoted = urllib.parse.quote(secret, safe="")
    return text.replace(secret, "***").replace(quoted, "***")


def run_tbls(
    config: Config, args: list[str]
) -> subprocess.CompletedProcess[str] | None:
    """Run tbls bounded, with the password in the environment only (None on timeout)."""
    env = {**os.environ, "PGPASSWORD": config.pg_password}
    try:
        return subprocess.run(
            ["tbls", *args],
            capture_output=True,
            text=True,
            check=False,
            timeout=300,
            env=env,
        )
    except subprocess.TimeoutExpired:
        log("error", "tbls timed out", args=" ".join(args[:3]))
        return None


def fetch_schema(config: Config, database: str) -> dict | None:
    """Extract one database's schema as tbls JSON, or None (logged) on failure."""
    result = run_tbls(config, ["out", "-t", "json", dsn(config, database)])
    if result is None or result.returncode != 0:
        err = (
            "" if result is None else redact(result.stderr.strip(), config.pg_password)
        )
        log("error", "tbls failed", database=database, err=err[-300:])
        return None
    parsed: dict = json.loads(result.stdout)
    return parsed


def fetch_diagram(config: Config, database: str) -> tuple[bytes | None, str]:
    """Best-effort ER diagram: SVG bytes when tbls emits one, else Mermaid text."""
    svg = run_tbls(config, ["out", "-t", "svg", dsn(config, database)])
    if svg is not None and svg.returncode == 0 and svg.stdout.lstrip().startswith("<"):
        return svg.stdout.encode(), ""
    mermaid = run_tbls(config, ["out", "-t", "mermaid", dsn(config, database)])
    if mermaid is not None and mermaid.returncode == 0:
        return None, mermaid.stdout
    return None, ""


# --- S3 (stdlib SigV4, path-style against an endpoint, virtual-host on AWS) ---


def object_url(config: Config, key: str = "", query: str = "") -> str:
    """The request URL for one object (or the bucket listing when key is empty)."""
    quoted = urllib.parse.quote(key, safe="/")
    if config.s3_endpoint:
        base = f"{config.s3_endpoint}/{config.s3_bucket}"
    else:
        base = f"https://{config.s3_bucket}.s3.{config.s3_region}.amazonaws.com"
    url = f"{base}/{quoted}" if quoted else base
    return f"{url}?{query}" if query else url


def canonical_query_string(query: str) -> str:
    """SigV4 canonical query: percent-encoded pairs sorted by name, then value."""
    pairs = sorted(urllib.parse.parse_qsl(query, keep_blank_values=True))
    return urllib.parse.urlencode(pairs, quote_via=urllib.parse.quote)


def sign_headers(config: Config, method: str, url: str, body: bytes) -> dict[str, str]:
    """SigV4 Authorization headers for one request (empty creds sign unsigned)."""
    now = datetime.now(UTC)
    amzdate = now.strftime("%Y%m%dT%H%M%SZ")
    parsed = urllib.parse.urlparse(url)
    payload_hash = hashlib.sha256(body).hexdigest()
    canonical_uri = parsed.path or "/"
    canonical_query = canonical_query_string(parsed.query)
    signed = "host;x-amz-content-sha256;x-amz-date"
    canonical = "\n".join(
        [
            method,
            canonical_uri,
            canonical_query,
            f"host:{parsed.netloc}\nx-amz-content-sha256:{payload_hash}\nx-amz-date:{amzdate}",
            "",
            signed,
            payload_hash,
        ]
    )
    scope = f"{now:%Y%m%d}/{config.s3_region}/s3/aws4_request"
    digest = hashlib.sha256(canonical.encode()).hexdigest()
    to_sign = f"AWS4-HMAC-SHA256\n{amzdate}\n{scope}\n{digest}"
    headers = {"x-amz-content-sha256": payload_hash, "x-amz-date": amzdate}
    if not config.s3_access_key:
        return headers

    k_date = hmac.new(
        ("AWS4" + config.s3_secret_key).encode(),
        now.strftime("%Y%m%d").encode(),
        hashlib.sha256,
    ).digest()
    k_region = hmac.new(k_date, config.s3_region.encode(), hashlib.sha256).digest()
    k_service = hmac.new(k_region, b"s3", hashlib.sha256).digest()
    k_signing = hmac.new(k_service, b"aws4_request", hashlib.sha256).digest()
    signature = hmac.new(k_signing, to_sign.encode(), hashlib.sha256).hexdigest()
    headers["Authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={config.s3_access_key}/{scope}, "
        f"SignedHeaders={signed}, Signature={signature}"
    )
    return headers


def s3_request(
    config: Config,
    method: str,
    key: str,
    body: bytes = b"",
    query: str = "",
    content_type: str = "",
) -> bytes:
    """One signed S3 request; returns the response body (empty for writes)."""
    url = object_url(config, key, query)
    headers = sign_headers(config, method, url, body)
    if content_type:
        headers["Content-Type"] = content_type
    request = urllib.request.Request(
        url, data=body or None, method=method, headers=headers
    )
    with urllib.request.urlopen(
        request, timeout=60
    ) as response:  # fixed store endpoints only
        return response.read()


def list_keys(config: Config) -> list[str]:
    """Every object key already stored under the site prefix (paginated)."""
    keys: list[str] = []
    token = ""
    while True:
        params = [("list-type", "2"), ("prefix", config.s3_prefix + "/")]
        if token:
            params.append(("continuation-token", token))
        query = canonical_query_string(urllib.parse.urlencode(params))
        body = s3_request(config, "GET", "", query=query)
        root = ET.fromstring(body)
        ns = {"s3": "http://s3.amazonaws.com/doc/2006-03-01/"}
        keys.extend(
            item.text or "" for item in root.findall(".//s3:Contents/s3:Key", ns)
        )
        if root.findtext("s3:IsTruncated", default="false", namespaces=ns) != "true":
            return keys
        token = root.findtext("s3:NextContinuationToken", default="", namespaces=ns)


def content_type_for(name: str) -> str:
    """The Content-Type for one published file name."""
    if name.endswith(".svg"):
        return "image/svg+xml"
    if name.endswith(".json"):
        return "application/json"
    if name.endswith(".js"):
        return "application/javascript"
    return "text/html; charset=utf-8"


def stale_keys(
    existing: list[str], files: dict[str, bytes], failed: list[str], prefix: str
) -> list[str]:
    """Objects to delete: under prefix/ only, not republished, not a failed db's."""
    keep = {prefix + name for name in files}
    for database in failed:
        for suffix in (".html", ".svg", ".json"):
            keep.add(f"{prefix}{database}{suffix}")
    preserved_prefixes = tuple(f"{prefix}{database}--" for database in failed)
    return [
        key
        for key in existing
        if key.startswith(prefix)
        and key not in keep
        and not key.startswith(preserved_prefixes)
    ]


def sync_site(config: Config, files: dict[str, bytes], failed: list[str]) -> None:
    """Upload every file, then delete stale objects under the site prefix only.

    A database that failed extraction keeps its previously published pages:
    a transient failure must not delete the last good documentation.
    """
    prefix = config.s3_prefix + "/"
    for name, data in sorted(files.items()):
        s3_request(
            config, "PUT", prefix + name, data, content_type=content_type_for(name)
        )
        log("info", "published", key=prefix + name, bytes=len(data))
    for key in stale_keys(list_keys(config), files, failed, prefix):
        s3_request(config, "DELETE", key)
        log("info", "removed stale", key=key)


def build_files(config: Config) -> tuple[dict[str, bytes], list[str]]:
    """Extract and render every database; returns (files, failed databases)."""
    schemas: dict[str, dict] = {}
    diagrams: dict[str, dict[str, str]] = {}
    files: dict[str, bytes] = {}
    failed: list[str] = []
    for database in config.databases:
        schema = fetch_schema(config, database)
        if schema is None:
            failed.append(database)
            continue
        schemas[database] = schema
        svg, mermaid = fetch_diagram(config, database)
        diagrams[database] = {"svg": "1" if svg else "", "mermaid": mermaid}
        if svg:
            files[f"{database}.svg"] = svg
    generated_at = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    for name, text in render_site(schemas, generated_at, diagrams).items():
        files[name] = text.encode()
    for database, schema in schemas.items():
        files[f"{database}.json"] = json.dumps(schema, indent=2).encode()
    # One shared explorer script for every graph page (loaded with src=).
    files["graph.js"] = (Path(__file__).resolve().parent / "graph.js").read_bytes()
    return files, failed


def main() -> int:
    """Generate the site, publish it, and exit nonzero if any database failed."""
    config = load_config()
    log(
        "info",
        "generating",
        databases=",".join(config.databases),
        prefix=config.s3_prefix,
    )
    files, failed = build_files(config)
    if not files:
        log("error", "nothing to publish")
        return 1
    try:
        sync_site(config, files, failed)
    except (urllib.error.URLError, OSError) as error:
        log("error", "publish failed", err=str(error))
        return 1
    log("info", "done", files=len(files), failed=",".join(failed))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
