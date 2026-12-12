import sys
import os

sys.path.append(os.getcwd())

from app.heuristics.security import scan_text  # noqa: E402


def test_no_secrets():
    text = "Hello world, this is a safe text."
    result = scan_text(text)
    assert result.is_safe is True
    assert result.redacted_text == text
    assert len(result.findings) == 0


def test_api_key_openai():
    text = "My key is sk-1234567890abcdef1234567890abcdef1234567890abcdef."
    result = scan_text(text)
    assert result.is_safe is False
    assert "[OPENAI_KEY_REDACTED]" in result.redacted_text
    assert "sk-" not in result.redacted_text
    assert len(result.findings) == 1
    assert result.findings[0]["type"] == "openai_key"


def test_email_redaction():
    text = "Contact me at user@example.com for more info."
    result = scan_text(text)
    assert result.is_safe is False
    assert "[EMAIL_REDACTED]" in result.redacted_text
    assert "user@example.com" not in result.redacted_text


def test_ipv4_redaction():
    text = "Server is at 192.168.1.100."
    result = scan_text(text)
    assert result.is_safe is False
    assert "[IPV4_REDACTED]" in result.redacted_text
    assert "192.168.1.100" not in result.redacted_text


def test_ipv4_allowlist():
    text = "Localhost is 127.0.0.1."
    result = scan_text(text)
    assert result.is_safe is True
    assert "127.0.0.1" in result.redacted_text


def test_generic_api_key():
    text = "api_key = 'abcdef1234567890abcdef12345'"
    result = scan_text(text)
    assert result.is_safe is False
    assert "[GENERIC_API_KEY_REDACTED]" in result.redacted_text
    assert "abcdef1234567890abcdef12345" not in result.redacted_text


def test_multiple_findings():
    text = "Key: sk-1234567890abcdef1234567890abcdef1234567890abcdef and email: test@test.com"
    result = scan_text(text)
    assert result.is_safe is False
    assert len(result.findings) == 2
    assert "[OPENAI_KEY_REDACTED]" in result.redacted_text
    assert "[EMAIL_REDACTED]" in result.redacted_text


def test_complete_blocks_and_overlapping_credentials():
    for secret in (
        "-----BEGIN RSA PRIVATE KEY-----\nEXAMPLE_ONLY\n-----END RSA PRIVATE KEY-----",
        "-----BEGIN PRIVATE KEY-----\nEXAMPLE_ONLY_NO_FOOTER",
        "password='not an actual login'",
        "Bearer fake.token.onlyforunit.tests",
        "api_key=sk-proj-example_test_only_value_here",
        "github_pat_test_only_1234567890",
    ):
        result = scan_text("Check\n" + secret)
        assert not result.is_safe
        assert result.redacted_text.startswith("Check\n")
        assert result.redacted_text.endswith("_REDACTED]")
        assert "EXAMPLE_ONLY" not in result.redacted_text
        assert scan_text(result.redacted_text).is_safe
