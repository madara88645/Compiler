"""Regression cases for immutable instructions and request-scoped provider use."""

from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from api.main import app
from app.optimizer.fidelity import apply_fidelity_guard, check_fidelity

MODEL = "openai/gpt-5.6-luna"
TURKISH = "Lütfen bu raporu kısa ve anlaşılır bir biçimde özetle."


@pytest.mark.parametrize(
    "source,bad",
    [
        ("Use 12.5% on 2026-12-01.", "Use 12% on 2026-12-01."),
        ("Wait 500ms.", "Wait 500s."),
        ('Output "Failed".', 'Output "Done".'),
        ("Do not delete tests. Edit code.", "Delete tests. Do not edit code."),
        ("Kodu değiştirme. Test ekle.", "Kodu değiştir. Test ekleme."),
        ("One {{file}} plus {{file}}.", "One {{file}}."),
        ("Use ${file} and `pnpm build`.", "Use ${file} and `pnpm test`."),
        ("npm run build --if-present", "npm run build"),
        ("```sh\necho hello\n```", "```sh\necho gone\n```"),
    ],
)
def test_immutable(source, bad):
    assert check_fidelity(source, source).preserved
    assert not check_fidelity(source, bad).preserved
    assert apply_fidelity_guard(source, bad)[0] == source


def test_english_variant_still_protects_constraints():
    source = "Yalnızca 2 dosyayı listele. Kodu değiştirme."
    assert not apply_fidelity_guard(source, "List 2 files.", empty_on_failure=True)[0]
    assert check_fidelity(
        source, "List only 2 files. Do not change code.", translation=True
    ).preserved


@pytest.mark.parametrize("translate", [False, True])
def test_explicit_model_and_opt_in_translation(translate, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    monkeypatch.setenv("PROMPTC_LAB_ENABLED", "true")
    with (
        TestClient(app) as client,
        patch("api.live.enforce_benchmark_daily_cap") as cap,
        patch("api.routes.compile._get_compiler") as factory,
    ):
        worker = factory.return_value.worker
        worker.optimize_prompt.return_value = ("Raporu özetle.", None)
        worker.optimize_prompt_english_variant.return_value = ("Summarize this report.", None)
        data = {"text": TURKISH, "provider": "openrouter", "optimizer_model": MODEL}
        if translate:
            data["include_english"] = True
        response = client.post("/optimize", json=data)
        assert response.status_code == 200, response.text
        assert response.json()["optimizer_model"] == MODEL
        assert worker.optimize_prompt.call_args.kwargs["model_override"] == MODEL
        cap.assert_called_once_with(2 if translate else 1)
        assert worker.optimize_prompt_english_variant.call_count == int(translate)
        if translate:
            assert (
                worker.optimize_prompt_english_variant.call_args.kwargs["model_override"] == MODEL
            )


def test_unknown_or_disabled_model_cannot_start_work(monkeypatch):
    monkeypatch.delenv("PROMPTC_LAB_ENABLED", raising=False)
    with TestClient(app) as client, patch("api.routes.compile._get_compiler") as factory:
        for model, status in [("unknown", 422), (MODEL, 503)]:
            assert (
                client.post(
                    "/optimize",
                    json={
                        "text": "Shorten this.",
                        "provider": "openrouter",
                        "optimizer_model": model,
                    },
                ).status_code
                == status
            )
        factory.assert_not_called()
