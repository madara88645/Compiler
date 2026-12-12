"""Paired, hand-authored regression cases. These are product expectations, not a model benchmark."""

import csv
from pathlib import Path

import pytest

from app.compiler import compile_text_v2
from app.readiness.analyzer import analyze_readiness


with (Path(__file__).parent / "fixtures/readiness_pairs.tsv").open(encoding="utf-8") as fixture:
    PAIRS = list(csv.DictReader(fixture, delimiter="\t"))


@pytest.mark.parametrize("pair", PAIRS, ids=lambda item: item["case"])
def test_paired_task_readiness(pair):
    for lang in ("tr", "en"):
        text = pair[lang]
        ir = compile_text_v2(text, offline_only=True, enable_context_retrieval=False)
        report = analyze_readiness(text, ir)
        if pair["expected"] != "noise":
            assert ir.language == lang, text
        # Explicit code requests are clear but still require approval under the current policy.
        if pair["expected"] == "review":
            assert analyze_readiness(text).verdict == "ready", text
            assert ir.policy.execution_mode == "human_approval_required"
            assert report.verdict == "risky", text
        else:
            assert report.verdict == pair["expected"], (text, report, ir.policy)
        if report.verdict == "clarify":
            assert report.questions, text
        if pair["case"] in ("api-contract", "checkout"):
            assert "legal" not in ir.policy.risk_domains
        if pair["case"] == "docs-only":
            assert any(rule.origin == "restriction" for rule in ir.constraints), text
