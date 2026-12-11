"""Tests for the schema-docs runner (deploy/schema-docs/run.py).

Covers the runner's pure logic: SigV4 canonical query ordering, the
stale-object prefix boundary, failed-database preservation, content types,
password-free DSNs and log redaction, and config resolution.
"""

from __future__ import annotations

import importlib.util
import subprocess
import sys
import unittest
from os import environ
from types import ModuleType
from unittest.mock import patch

_RUN_PATH = "deploy/schema-docs/run.py"


def load_runner() -> ModuleType:
    """Load the runner module by path (it is not a package)."""
    spec = importlib.util.spec_from_file_location("schema_docs_run", _RUN_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


run = load_runner()


def make_config(**overrides: object) -> object:
    """A Config with test defaults, overridable per test."""
    fields: dict[str, object] = {
        "databases": ["users"],
        "pg_host": "postgres",
        "pg_port": "5432",
        "pg_user": "rss",
        "pg_password": "s3cr3t!pw",
        "s3_bucket": "bucket",
        "s3_prefix": "apps/schema-docs",
        "s3_region": "us-east-1",
        "s3_endpoint": "http://seaweedfs:8333",
        "s3_access_key": "workbench",
        "s3_secret_key": "workbench-secret",
    }
    fields.update(overrides)
    return run.Config(**fields)


class CanonicalQueryTest(unittest.TestCase):
    def test_sorts_pairs_by_name_then_value(self) -> None:
        query = run.canonical_query_string("prefix=apps%2Fschema-docs%2F&list-type=2")
        self.assertEqual(query, "list-type=2&prefix=apps%2Fschema-docs%2F")

    def test_continuation_token_sorts_first(self) -> None:
        query = run.canonical_query_string("list-type=2&prefix=p&continuation-token=t")
        self.assertEqual(query, "continuation-token=t&list-type=2&prefix=p")


class StaleKeysTest(unittest.TestCase):
    def test_deletes_only_stale_keys_inside_the_prefix(self) -> None:
        existing = [
            "apps/schema-docs/index.html",
            "apps/schema-docs/old.html",
            "apps/schema-docs-old/keep.html",
            "apps/other-app/page.html",
        ]
        stale = run.stale_keys(existing, {"index.html": b"x"}, [], "apps/schema-docs/")
        self.assertEqual(stale, ["apps/schema-docs/old.html"])

    def test_failed_database_pages_are_preserved(self) -> None:
        existing = [
            "apps/schema-docs/index.html",
            "apps/schema-docs/users.html",
            "apps/schema-docs/users.json",
            "apps/schema-docs/users.svg",
            "apps/schema-docs/users--public.accounts.html",
        ]
        stale = run.stale_keys(
            existing, {"index.html": b"x"}, ["users"], "apps/schema-docs/"
        )
        self.assertEqual(stale, [])


class DsnAndRedactTest(unittest.TestCase):
    def test_dsn_carries_no_password(self) -> None:
        config = make_config()
        dsn = run.dsn(config, "users")
        self.assertNotIn("s3cr3t", dsn)
        self.assertIn("postgres://rss@postgres:5432/users", dsn)

    def test_redact_blanks_raw_and_quoted_secret(self) -> None:
        text = "dial s3cr3t!pw and s3cr3t%21pw failed"
        self.assertEqual(run.redact(text, "s3cr3t!pw"), "dial *** and *** failed")


class ContentTypeTest(unittest.TestCase):
    def test_content_types_by_suffix(self) -> None:
        self.assertEqual(run.content_type_for("users.svg"), "image/svg+xml")
        self.assertEqual(run.content_type_for("users.json"), "application/json")
        self.assertEqual(run.content_type_for("graph.js"), "application/javascript")
        self.assertEqual(run.content_type_for("users.html"), "text/html; charset=utf-8")


class LoadConfigTest(unittest.TestCase):
    def test_missing_bucket_fails(self) -> None:
        with (
            patch.dict(environ, {"S3_BUCKET": ""}, clear=False),
            self.assertRaises(SystemExit),
        ):
            run.load_config()

    def test_prefix_composition(self) -> None:
        env = {"S3_BUCKET": "bucket", "S3_PREFIX": "/apps/"}
        with patch.dict(environ, env, clear=False):
            self.assertEqual(run.load_config().s3_prefix, "apps/schema-docs")

    def test_prefix_absent(self) -> None:
        env = {"S3_BUCKET": "bucket", "S3_PREFIX": ""}
        with patch.dict(environ, env, clear=False):
            self.assertEqual(run.load_config().s3_prefix, "schema-docs")


class RunTblsTimeoutTest(unittest.TestCase):
    def test_timeout_returns_none_instead_of_hanging(self) -> None:
        config = make_config()
        with patch.object(
            run.subprocess, "run", side_effect=subprocess.TimeoutExpired(["tbls"], 300)
        ):
            self.assertIsNone(run.run_tbls(config, ["out", "-t", "json", "dsn"]))


class ListKeysPaginationTest(unittest.TestCase):
    def test_follows_continuation_tokens_with_trailing_slash_prefix(self) -> None:
        config = make_config()
        queries: list[str] = []
        ns = 'xmlns="http://s3.amazonaws.com/doc/2006-03-01/"'
        page1 = (
            f"<ListBucketResult {ns}><IsTruncated>true</IsTruncated>"
            "<NextContinuationToken>tok123</NextContinuationToken>"
            "<Contents><Key>apps/schema-docs/a.html</Key></Contents></ListBucketResult>"
        ).encode()
        page2 = (
            f"<ListBucketResult {ns}><IsTruncated>false</IsTruncated>"
            "<Contents><Key>apps/schema-docs/b.html</Key></Contents></ListBucketResult>"
        ).encode()

        def fake_request(
            _config: object,
            _method: str,
            _key: str,
            body: bytes = b"",
            query: str = "",
            content_type: str = "",
        ) -> bytes:
            queries.append(query)
            return page2 if "continuation-token" in query else page1

        with patch.object(run, "s3_request", fake_request):
            keys = run.list_keys(config)
        self.assertEqual(keys, ["apps/schema-docs/a.html", "apps/schema-docs/b.html"])
        self.assertIn("prefix=apps%2Fschema-docs%2F", queries[0])
        self.assertIn("continuation-token=tok123", queries[1])


if __name__ == "__main__":
    unittest.main()
