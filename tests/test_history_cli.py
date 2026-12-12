from typer.testing import CliRunner

from app.history import HistoryEntry, HistoryManager
from cli.main import app


runner = CliRunner()


def test_history_cli_reads_real_sqlite_store(tmp_path, monkeypatch):
    manager = HistoryManager(str(tmp_path / "history.db"))
    manager.save(
        HistoryEntry(
            id="optimizer-entry",
            prompt_text="Explain bounded retry budgets",
            source="evolution",
            score=91.0,
            metadata={"run_id": "run-1"},
        )
    )
    monkeypatch.setattr("cli.commands.analytics.get_history_manager", lambda: manager)

    list_result = runner.invoke(app, ["history", "list"])
    search_result = runner.invoke(app, ["history", "search", "bounded"])
    show_result = runner.invoke(app, ["history", "show", "optimizer-entry"])
    stats_result = runner.invoke(app, ["history", "stats"])

    assert list_result.exit_code == 0, list_result.exception
    assert search_result.exit_code == 0, search_result.exception
    assert show_result.exit_code == 0, show_result.exception
    assert stats_result.exit_code == 0, stats_result.exception
    assert "Explain bounded retry budgets" in list_result.stdout
    assert "optimizer-entry" in show_result.stdout
    assert "evolution" in show_result.stdout
    assert "Explain bounded retry budgets" in show_result.stdout
    assert "Total Entries: 1" in stats_result.stdout


def test_history_cli_json_serializes_real_entries(tmp_path, monkeypatch):
    manager = HistoryManager(str(tmp_path / "history.db"))
    manager.save(HistoryEntry(id="json-entry", prompt_text="JSON history"))
    monkeypatch.setattr("cli.commands.analytics.get_history_manager", lambda: manager)

    result = runner.invoke(app, ["history", "list", "--json"])

    assert result.exit_code == 0, result.exception
    assert '"id": "json-entry"' in result.stdout


def test_history_cli_search_supports_literal_percent_and_underscore_queries(tmp_path, monkeypatch):
    manager = HistoryManager(str(tmp_path / "history.db"))
    manager.save(HistoryEntry(id="percent-entry", prompt_text="Ship 100% confidence"))
    manager.save(HistoryEntry(id="underscore-entry", prompt_text="Protect retry_budget keys"))
    monkeypatch.setattr("cli.commands.analytics.get_history_manager", lambda: manager)

    percent_result = runner.invoke(app, ["history", "search", "%"])
    underscore_result = runner.invoke(app, ["history", "search", "_"])

    assert percent_result.exit_code == 0, percent_result.exception
    assert "Ship 100% confidence" in percent_result.stdout
    assert "Protect retry_budget keys" not in percent_result.stdout

    assert underscore_result.exit_code == 0, underscore_result.exception
    assert "Protect retry_budget keys" in underscore_result.stdout
    assert "Ship 100% confidence" not in underscore_result.stdout


def test_history_filters_before_limit_and_returns_json_when_empty(tmp_path, monkeypatch):
    from datetime import datetime
    import json

    manager = HistoryManager(str(tmp_path / "by-source.db"))
    for day, source in enumerate(["optimizer", "user", "user"], start=1):
        manager.save(
            HistoryEntry(
                id=str(day), source=source, prompt_text="Example", timestamp=datetime(2026, 1, day)
            )
        )
    monkeypatch.setattr("cli.commands.analytics.get_history_manager", lambda: manager)
    result = runner.invoke(
        app, ["history", "list", "--limit", "1", "--source", "optimizer", "--json"]
    )
    assert result.exit_code == 0, result.exception
    assert [entry["id"] for entry in json.loads(result.stdout)] == ["1"]
    empty = runner.invoke(app, ["history", "list", "--source", "not-there", "--json"])
    assert empty.exit_code == 0 and json.loads(empty.stdout) == []
