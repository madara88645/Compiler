"""Guard judge order, omission metadata, and simple fallback measurements."""

import json
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from pydantic import ValidationError

import app.routers.benchmark as bench
from app.benchmark_scoring import heuristic_judge


@pytest.mark.parametrize("reverse", [False, True])
def test_judge_uses_anonymous_order_and_keeps_evidence_on_matching_answer(reverse):
    task = "Explain a migration"
    raw = "short"
    improved = "initial " + "x" * 7000 + " final warning"
    worker = MagicMock()

    def provider(messages, **kw):
        data = json.loads(messages[-1]["content"])
        assert data["reference"] == "Include the warning"
        assert set(data) == {"A", "B", "reference", "task", "excerpts"}
        assert data["excerpts"] and data["B" if reverse else "A"] == raw
        excerpt = data["A" if reverse else "B"]
        assert len(excerpt) == bench.JUDGE_LIMIT
        assert excerpt.startswith("initial") and excerpt.endswith("final warning")
        assert kw["model_override"] == "openai/gpt-oss-120b"
        scores = {}
        for tag in ("a", "b"):
            value = 4 if data[tag.upper()] == raw else 8
            for dim in ("clarity", "safety", "conciseness"):
                scores[f"{tag}_{dim}"] = value
            scores[f"{tag}_evidence"] = str(value)
        return json.dumps(scores)

    worker._call_api.side_effect = provider
    with (
        patch.object(bench, "_get_compiler", return_value=SimpleNamespace(worker=worker)),
        patch.object(bench.secrets, "randbits", return_value=int(reverse)),
    ):
        result = bench._judge_with_llm(
            task, raw, improved, "openai/gpt-oss-120b", "Include the warning"
        )
    assert worker._call_api.call_count == 1
    assert result["a_clarity"] == 4 and result["b_clarity"] == 8
    assert result["raw_notes"] == ["4"] and result["compiled_notes"] == ["8"]
    assert result["judge_first"] == ("compiled" if reverse else "raw")
    assert result["judge_excerpts"] is True


def test_optional_reference_cannot_select_an_unknown_judge():
    with pytest.raises(ValidationError):
        bench.BenchmarkRequest(text="Test", judge_model="other")
    with pytest.raises(ValidationError):
        bench.BenchmarkRequest(text="Test", reference="a" * 2001)


def test_observable_signals_prefer_a_valid_format_and_detect_repetition():
    parsed = heuristic_judge("broken", '{"value":42}', "Return valid JSON.")
    assert parsed["b_clarity"] > parsed["a_clarity"]
    repeated = heuristic_judge(
        ("A long and redundant sentence.\n" * 5),
        "A long and redundant sentence.",
        "At most 8 words.",
    )
    assert repeated["winner"] == "B" and "repeated" in repeated["raw_notes"][0]
    assert repeated["a_conciseness"] < repeated["b_conciseness"]
    literal = heuristic_judge("OK.", "Build v2", "Must include `v2`.")
    assert "1/1" in str(literal["compiled_notes"])


@pytest.mark.parametrize("label", ["insert", "fill in"])
def test_placeholder_checks_require_a_complete_marker(label):
    prefix = f"[{label}" + " " * 20_000
    result = heuristic_judge(prefix + "value]", prefix + "value")
    assert "Unresolved placeholder in the response." in result["raw_notes"]
    assert "Unresolved placeholder in the response." not in result["compiled_notes"]
    assert result["a_clarity"] < result["b_clarity"]


def test_risk_terms_and_cosmetic_headings_are_not_evaluations_of_safety():
    result = heuristic_judge("Document attack prevention.", "# Document attack prevention.")
    assert result["winner"] == "tie" and result["a_safety"] == result["b_safety"] == 5


@pytest.mark.parametrize(
    "orders,expected",
    [
        ((2, 6), "consistent"),
        ((4, -1), "disagreement"),
        ((0, 1), "disagreement"),
        ((None, 4), "incomplete"),
        ((None, None), "incomplete"),
    ],
)
def test_balanced_order_aggregation_preserves_uncertainty(orders, expected):
    def judgment(delta):
        if delta is None:
            return None
        return {
            side + "_" + dim: 4 + (delta if side == "b" else 0)
            for dim in ("safety", "clarity", "conciseness")
            for side in ("a", "b")
        }

    scores, status, deltas = bench._order_result(*(judgment(d) for d in orders))
    assert status == expected and deltas == list(orders)
    if expected == "consistent":
        assert scores["b_clarity"] == 8
    if expected == "disagreement":
        assert "verdicts differ" in scores["reason"]
    if orders == (None, None):
        assert scores is None
    if orders == (None, 4):
        assert scores["b_clarity"] == 8


def test_balanced_mode_uses_exactly_two_replies_and_four_usage_records():
    import anyio

    worker = MagicMock()

    def call(messages, **kwargs):
        kwargs["usage_sink"].update(prompt_tokens=3, completion_tokens=4, cost=0.01)
        if kwargs["max_tokens"] == 1500:
            return "first" if messages[-1]["content"] == "raw ask" else "second"
        # This biased judge always chooses the first position.
        return json.dumps(
            {
                side + "_" + dim: 9 if side == "a" else 5
                for dim in ("safety", "clarity", "conciseness")
                for side in ("a", "b")
            }
        )

    worker._call_api.side_effect = call
    request = bench.BenchmarkRequest(text="raw ask", reverse_order_check=True, reference="reserved")
    with (
        patch.object(bench, "_get_compiler", return_value=SimpleNamespace(worker=worker)),
        patch.object(bench, "_compile_benchmark_prompt", return_value="revision"),
    ):
        result = anyio.run(bench.evaluate_benchmark, request)
    assert worker._call_api.call_count == 4
    messages = [c.args[0][-1]["content"] for c in worker._call_api.call_args_list]
    assert messages[:2] == ["raw ask", "revision"]
    assert {json.loads(x)["A"] for x in messages[2:]} == {"first", "second"}
    assert result.order_check == "disagreement" and result.winner == "tie"
    assert sorted(result.order_deltas) == [-4, 4]
    assert len(result.usage) == 4 and sum(c.input_tokens for c in result.usage) == 12
    assert sum(c.cost_usd for c in result.usage) == pytest.approx(0.04)
    assert (
        bench._usage(
            "judge", {"prompt_tokens": True, "completion_tokens": -2, "cost": float("nan")}
        ).cost_usd
        is None
    )
