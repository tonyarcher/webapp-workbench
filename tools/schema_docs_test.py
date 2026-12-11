"""Tests for the schema-docs static renderer (deploy/schema-docs/render.py)."""

from __future__ import annotations

import importlib.util
import sys
import unittest
from pathlib import Path
from types import ModuleType

_RENDER_PATH = (
    Path(__file__).resolve().parents[1] / "deploy" / "schema-docs" / "render.py"
)


def load_render() -> ModuleType:
    """Load the deploy renderer module by path (it is not a package)."""
    spec = importlib.util.spec_from_file_location("schema_docs_render", _RENDER_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


render = load_render()

SAMPLE: dict = {
    "name": "users",
    "desc": "Identity <script>alert(1)</script>",
    "tables": [
        {
            "name": "accounts",
            "schema": "public",
            "type": "BASE TABLE",
            "comment": "one row per account",
            "columns": [
                {
                    "name": "id",
                    "type": "bigint",
                    "nullable": False,
                    "default": None,
                    "comment": "",
                },
                {
                    "name": "email",
                    "type": "text",
                    "nullable": True,
                    "default": None,
                    "comment": "login",
                },
            ],
            "constraints": [
                {
                    "name": "accounts_pkey",
                    "type": "PRIMARY KEY",
                    "def": "PRIMARY KEY (id)",
                    "table": "accounts",
                    "columns": ["id"],
                },
                {
                    "name": "accounts_email_key",
                    "type": "UNIQUE",
                    "def": "UNIQUE (email)",
                    "table": "accounts",
                    "columns": ["email"],
                },
            ],
            "indexes": [
                {
                    "name": "accounts_email_idx",
                    "def": "CREATE INDEX ... (email)",
                    "table": "accounts",
                    "columns": ["email"],
                },
            ],
        }
    ],
    "relations": [
        {
            "table": "sessions",
            "columns": ["account_id"],
            "parent_table": "accounts",
            "parent_columns": ["id"],
            "cardinality": "zero_or_more",
            "parent_cardinality": "exactly_one",
        }
    ],
}


class RenderSiteTest(unittest.TestCase):
    def test_index_links_each_database_with_counts(self) -> None:
        pages = render.render_site({"users": SAMPLE}, "2026-12-11T00:00:00Z")
        index = pages["index.html"]
        self.assertIn('href="users.html"', index)
        self.assertIn("users", index)
        self.assertIn("2026-12-11T00:00:00Z", index)

    def test_database_page_lists_tables_columns_constraints_indexes(self) -> None:
        pages = render.render_site({"users": SAMPLE}, "2026-12-11T00:00:00Z")
        page = pages["users.html"]
        self.assertIn("public.accounts", page)
        self.assertIn("bigint", page)
        self.assertIn("accounts_pkey", page)
        self.assertIn("accounts_email_idx", page)
        self.assertIn("sessions", page)

    def test_database_page_escapes_html_in_comments(self) -> None:
        pages = render.render_site({"users": SAMPLE}, "2026-12-11T00:00:00Z")
        page = pages["users.html"]
        self.assertNotIn("<script>alert(1)</script>", page)
        self.assertIn("&lt;script&gt;", page)

    def test_primary_key_column_is_marked(self) -> None:
        pages = render.render_site({"users": SAMPLE}, "2026-12-11T00:00:00Z")
        self.assertIn("PK", pages["users.html"])

    def test_table_page_has_relations_picture(self) -> None:
        schema = {
            "name": "users",
            "tables": SAMPLE["tables"]
            + [
                {
                    "name": "sessions",
                    "schema": "public",
                    "type": "BASE TABLE",
                    "comment": "",
                    "columns": [
                        {
                            "name": "id",
                            "type": "bigint",
                            "nullable": False,
                            "default": None,
                            "comment": "",
                        },
                        {
                            "name": "account_id",
                            "type": "bigint",
                            "nullable": False,
                            "default": None,
                            "comment": "",
                        },
                    ],
                    "constraints": [
                        {
                            "name": "sessions_account_fk",
                            "type": "FOREIGN KEY",
                            "def": "FK",
                            "table": "sessions",
                            "columns": ["account_id"],
                        },
                    ],
                    "indexes": [],
                }
            ],
            "relations": [
                {
                    "table": "public.sessions",
                    "columns": ["account_id"],
                    "parent_table": "public.accounts",
                    "parent_columns": ["id"],
                }
            ],
        }
        pages = render.render_site({"users": schema}, "2026-12-11T00:00:00Z")
        table_page = pages["users--public.accounts.html"]
        self.assertIn("Relations picture", table_page)
        self.assertIn("<svg", table_page)
        self.assertIn('href="users--public.sessions.html"', table_page)
        self.assertIn("account_id", table_page)
        self.assertIn('href="users--public.accounts.html"', pages["users.html"])

    def test_graph_page_embeds_data_and_script(self) -> None:
        pages = render.render_site({"users": SAMPLE}, "2026-12-11T00:00:00Z")
        graph = pages["users--graph.html"]
        self.assertIn('<script src="graph.js"></script>', graph)
        self.assertIn('id="graph-data"', graph)
        self.assertIn("public.accounts", graph)
        self.assertIn('href="users--graph.html"', pages["users.html"])
        self.assertIn(
            "users--graph.html#public.accounts", pages["users--public.accounts.html"]
        )

    def test_empty_schema_does_not_crash(self) -> None:
        pages = render.render_site(
            {"empty": {"name": "empty", "tables": []}}, "2026-12-11T00:00:00Z"
        )
        self.assertIn("empty", pages["empty.html"])
        self.assertIn("empty", pages["index.html"])


if __name__ == "__main__":
    unittest.main()
