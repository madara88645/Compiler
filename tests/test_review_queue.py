"""Queue and public repository ingestion, with no live GitHub calls."""

from __future__ import annotations

import asyncio

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError

from api.main import app
from api.routes import review
from app.pr_safety.path_rules import extract_scope_terms
from app.pr_safety.queue import MAX_PATCH, Change, Queue, analyze_queue

BLOCK = "@@ -1 +1 @@\n-def previous_name():\n+def updated_name():"


def pull(num, path="app/parser.py", patch=BLOCK, **overrides):
    return {
        "number": num,
        "title": "Update the parser",
        "files": [{"path": path, "patch": patch}],
        **overrides,
    }


def results(*items):
    return {row["number"]: row for row in analyze_queue(Queue(pulls=list(items)))}


def test_overlap_uses_changed_lines_and_path():
    rows = results(
        pull(1),
        pull(2, patch=BLOCK.replace("-1 +1", "-14 +28")),
        pull(3, patch=BLOCK.replace("updated", "private")),
        pull(4, "app/writer.py"),
    )
    assert rows[1]["related"] == [
        {"number": 2, "path": "app/parser.py", "sameEdit": True},
        {"number": 3, "path": "app/parser.py", "sameEdit": False},
    ]
    assert not rows[4]["related"]
    assert any("previous_name" in note for note in rows[1]["reasons"])
    assert "patch" not in rows[1]


def test_truncated_and_renamed_file():
    rows = results(
        pull(1),
        pull(
            2,
            files=[
                {
                    "path": "app/moved.py",
                    "previous": "app/parser.py",
                    "status": "renamed",
                    "truncated": True,
                    "patch": BLOCK,
                }
            ],
        ),
    )
    assert rows[2]["paths"] == ["app/moved.py", "app/parser.py"]
    assert rows[2]["related"] == [{"number": 1, "path": "app/parser.py", "sameEdit": False}]
    assert any("missing or truncated" in note for note in rows[2]["reasons"])
    assert not any("lost definitions" in note for note in rows[2]["reasons"])


def test_removed_and_reintroduced_symbol_not_flagged():
    changed = "@@ -1 +1 @@\n-def foo():\n+def foo(param):"
    row = results(pull(1, patch=changed))[1]
    assert not any("lost definitions" in r for r in row["reasons"])


def test_queue_is_advisory_and_incomplete_is_unknown():
    rows = results(
        pull(1, files=[]),
        pull(2, files=[{"path": "tests/test_util.py", "status": "removed"}]),
        pull(3, path="README.md", patch="+Hello", title="Docs: README", ci="passing", behind=0),
        pull(4, path="README.py", patch="+print(1)", title="docs: readme"),
        pull(5, path="docs/foo.md", patch="", draft=True),
        pull(6, path="docs/other.md", patch="", ci="failing"),
    )
    assert not rows[1]["complete"] and rows[1]["verdict"] == "hold"
    assert rows[2]["action"] == "Inspect first"
    assert any("Removed file" in reason for reason in rows[2]["reasons"])
    assert rows[3]["action"] == "Read docs"
    assert rows[4]["action"] != "Read docs"
    assert rows[5]["verdict"] == rows[6]["verdict"] == "hold"
    assert all(r["verdict"] != "merge" for r in rows.values())
    assert "test" not in extract_scope_terms("Show latest version", "")


@pytest.mark.parametrize("path", ["/a", "../a", "a/../b", "a//b", "dir\n", "C:\\temp\\test.py"])
def test_relative_paths(path):
    with pytest.raises(ValidationError):
        Change(path=path)


def test_queue_endpoint_validation():
    with TestClient(app) as client:
        assert (
            client.post("/review/queue", json={"pulls": [pull(1)]}).json()["results"][0]["number"]
            == 1
        )
        for req in (
            [],
            [pull(1), pull(1)],
            [pull(2, patch="a" * (MAX_PATCH + 1))],
            [pull(n + 1) for n in range(13)],
        ):
            assert client.post("/review/queue", json={"pulls": req}).status_code == 422


@pytest.mark.parametrize(
    "repo",
    [
        "a/..",
        "/a/b",
        "https://other.example/a/b",
        "https://github.com/a/b?x=1",
        "a/b/c",
        "u/repo#ref",
    ],
)
def test_only_repositories(repo):
    with pytest.raises(ValidationError):
        review.RepoRequest(repository=repo)


@pytest.mark.parametrize(
    ("checks", "expected"),
    [
        ([], "unknown"),
        ([("completed", "neutral")], "unknown"),
        ([("in_progress", None)], "pending"),
        ([("completed", "success"), ("completed", "skipped")], "passing"),
        ([("completed", "failure"), ("queued", None)], "failing"),
    ],
)
def test_ci_signals(checks, expected):
    payload = {
        "total_count": len(checks),
        "check_runs": [{"status": s, "conclusion": c} for s, c in checks],
    }
    assert review._checks(payload) == expected
    if expected == "passing":
        assert review._checks(dict(payload, total_count=101)) == "unknown"


def mock_github(monkeypatch, respond):
    real = httpx.AsyncClient

    def client(**kwargs):
        assert kwargs["follow_redirects"] is False
        return real(**kwargs, transport=httpx.MockTransport(respond))

    monkeypatch.setattr(review.httpx, "AsyncClient", client)


@pytest.mark.parametrize(
    ("status", "body", "expected"),
    [
        (200, {"private": True, "full_name": "u/repo"}, 404),
        (200, {"private": False, "full_name": "u/other"}, 404),
        (301, {}, 502),
        (403, {}, 429),
        (404, {}, 404),
        (200, {"text": "x" * 1_500_000}, 413),
    ],
)
def test_public_only(monkeypatch, status, body, expected):
    def respond(req):
        assert str(req.url) == "https://api.github.com/repos/u/repo"
        return httpx.Response(status, json=body)

    mock_github(monkeypatch, respond)
    with pytest.raises(HTTPException) as error:
        asyncio.run(review.github(review.RepoRequest(repository="https://github.com/u/repo/")))
    assert error.value.status_code == expected


def test_read_only_live_shape(monkeypatch):
    sha = "b" * 40
    paths = []

    def respond(req):
        assert req.method == "GET" and req.url.host == "api.github.com"
        assert "authorization" not in req.headers
        path = req.url.path.removeprefix("/repos/u/repo")
        paths.append(path)
        if not path:
            data = {"private": False, "full_name": "U/repo", "default_branch": "main"}
        elif path == "/pulls":
            assert req.url.params["page"] == "2"
            data = [
                {"number": 13, "title": "Review", "head": {"sha": sha}, "base": {"sha": "a" * 40}}
            ]
        elif path == "/pulls/13/files":
            data = [{"filename": "app/parser.py", "patch": BLOCK, "additions": 3, "deletions": 1}]
        elif path.endswith("check-runs"):
            return httpx.Response(429)
        elif path.startswith("/compare/"):
            data = {"behind_by": 0}
        elif path == "/commits":
            data = [
                {
                    "sha": sha,
                    "commit": {"message": "Change 1\nmore", "committer": {"date": "2026-10-22"}},
                }
            ]
        elif path == "/issues":
            data = [{"number": 4, "title": "docs", "updated_at": "2026-10-21", "pull_request": {}}]
        else:
            raise AssertionError(path)
        return httpx.Response(200, json=data)

    mock_github(monkeypatch, respond)
    request = review.RepoRequest(repository="u/repo", page=2)
    result = asyncio.run(review.github(request))
    row = result["results"][0]
    assert row["head"] == sha and row["ci"] == "unknown"
    assert row["complete"] and "missing or truncated" in " ".join(row["reasons"])
    info = asyncio.run(review.activity(request))
    assert info["commits"][0]["title"] == "Change 1" and info["items"][0]["pr"]
    assert len(paths) == 8


def test_only_equal_complete_patches_are_reported_as_full_matches():
    partial = pull(
        3,
        files=[
            {"path": "app/parser.py", "patch": BLOCK},
            {"path": "docs/readme.md", "patch": "+text"},
        ],
    )
    rows = results(
        pull(1),
        pull(2),
        partial,
        pull(4, complete=False),
        pull(5, patch=BLOCK.replace("-1 +1", "-42 +43")),
    )
    assert rows[1]["matching"] == [2]
    assert rows[1]["anchors"] == {"app/parser.py": "-1"}
    assert rows[5]["anchors"] == {"app/parser.py": "-42"}
    assert rows[3]["matching"] == rows[4]["matching"] == rows[5]["matching"] == []
    assert any(r["sameEdit"] for r in rows[3]["related"])


def test_first_change_lines_count_context_and_exclude_missing_data():
    patch = "@@ -4,2 +4,3 @@\n first\n second\n+new line"
    row = results(
        pull(7, patch=patch),
        pull(8, files=[{"path": "docs/a.md", "truncated": True, "patch": patch}]),
    )
    assert row[7]["anchors"] == {"app/parser.py": "+6"}
    assert row[8]["anchors"] == {}


def test_removed_anchors_follow_old_lines_and_respect_reappearances():
    patch = "@@ -12,4 +20,3 @@\n context\n+new line\n-def gone():\n-class Kept:\n@@ -94 +101 @@\n+class Kept:"
    row = results(pull(1, patch=patch))[1]
    assert row["anchors"]["app/parser.py"] == "+21"
    assert row["removedDefinitions"] == [{"path": "app/parser.py", "symbol": "gone", "line": 13}]
    assert len(row["diffIds"]["app/parser.py"]) == 64
    assert not results(pull(2, patch=None))[2]["removedDefinitions"]


def test_historical_queues_distinguish_path_overlap_and_matching_supplied_patches():
    from pathlib import Path

    def replay(name):
        path = Path(__file__).parent / "fixtures" / f"review-{name}.json"
        queue = Queue.model_validate_json(path.read_bytes())
        rows = {r["number"]: r for r in analyze_queue(queue)}
        assert len(rows) == 10
        assert all(
            r["ci"] == "unknown" and r["behind"] is None and r["verdict"] != "merge"
            for r in rows.values()
        )
        return rows

    scope = replay("scope")
    assert scope[780]["action"] == "Inspect first"
    assert {
        "path": "app/llm_engine/client.py",
        "symbol": "_sanitize_skill_definition_plain",
        "line": 253,
    } in scope[780]["removedDefinitions"]
    assert any("missing or truncated" in note for note in scope[780]["reasons"])
    assert scope[807]["tests"] == ["tests/test_skills_generator.py"]
    assert all(
        scope[n]["action"] == "Read docs" and not scope[n]["matching"] for n in (1135, 1100, 1099)
    )
    assert not scope[1237]["matching"] and len(scope[1237]["related"]) == 4
    overlap = replay("overlap")
    assert overlap[1314]["matching"] == [1300]
    assert set(overlap[1311]["matching"]) == {1297, 1299}
    assert not overlap[1296]["matching"] and overlap[1296]["action"] == "Check evidence"
    assert not overlap[1298]["matching"] and overlap[1298]["related"][0]["number"] == 1272
