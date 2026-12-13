import os
from copy import copy
import json
import logging
import re
from pathlib import Path
from typing import Optional, Dict, Any
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError

# Load .env file if it exists (for API keys)
try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

from openai import OpenAI, APIError
from .schemas import WorkerResponse, QualityReport, LLMFixResponse
from .skill_output_fidelity import build_output_fidelity_guidance
from app.heuristics.security import scan_text
from app.llm.connections import connections
from app.llm.inference import generate_text
from app.llm.openrouter_models import (
    has_openrouter_key,
    is_openrouter_url,
    prepare_openrouter_model,
)

OPENROUTER_DEFAULT_MODEL = "openai/gpt-oss-20b"
OPENROUTER_DEFAULT_BASE_URL = "https://openrouter.ai/api/v1"
# The configured OpenRouter model is a mandatory-reasoning model whose current
# metadata exposes low/medium/high effort levels. Keep this targeted so other
# OpenRouter models do not receive an unsupported request parameter.
OPENROUTER_SWARM_REASONING_MODEL = "openai/gpt-oss-20b"
SWARM_REASONING_EFFORT = "low"
DEFAULT_MODEL = os.environ.get("OPENROUTER_MODEL", OPENROUTER_DEFAULT_MODEL)
DEFAULT_BASE_URL = os.environ.get("OPENROUTER_BASE_URL", OPENROUTER_DEFAULT_BASE_URL)
PROMPTS_DIR = Path(__file__).parent / "prompts"
WORKER_PROMPT_PATH = PROMPTS_DIR / "worker_v1.md"
WORKER_CONSERVATIVE_PROMPT_PATH = PROMPTS_DIR / "worker_conservative.md"
COACH_PROMPT_PATH = PROMPTS_DIR / "quality_coach.md"
AGENT_GENERATOR_PROMPT_PATH = PROMPTS_DIR / "agent_generator.md"
SKILLS_GENERATOR_PROMPT_PATH = PROMPTS_DIR / "skills_generator.md"
MULTI_AGENT_PLANNER_PROMPT_PATH = PROMPTS_DIR / "multi_agent_planner.md"

# Allow overriding timeout via env var
try:
    HARD_TIMEOUT_SECONDS = int(os.environ.get("LLM_TIMEOUT", 30))
except ValueError:
    HARD_TIMEOUT_SECONDS = 30

# Full agent/swarm/skill artifacts can take longer than a short compilation.
# Keep this bounded below the generator proxy's 150-second deadline.
try:
    GENERATOR_TIMEOUT_SECONDS = int(os.environ.get("LLM_GENERATOR_TIMEOUT", "90"))
    if not 1 <= GENERATOR_TIMEOUT_SECONDS <= 120:
        GENERATOR_TIMEOUT_SECONDS = 90
except ValueError:
    GENERATOR_TIMEOUT_SECONDS = 90

COACH_TIMEOUT_SECONDS = 20
logger = logging.getLogger("promptc.llm.client")

_SINGLE_AGENT_PATTERNS = [
    re.compile(
        r"\n## Example Code \(Pseudo-code Skeleton\).*?(?=\n## TONE & STYLE)",
        flags=re.DOTALL,
    ),
    re.compile(r"\n## OPTIONAL EXAMPLE CODE SECTION.*?(?=\n## INPUT HANDLING)", flags=re.DOTALL),
    re.compile(r"^- In Example Code:.*\n", flags=re.MULTILINE),
    re.compile(r"^- Keep code examples.*\n", flags=re.MULTILINE),
    re.compile(r"^- Only include an `## Example Code .*?$\n?", flags=re.MULTILINE),
]

_MULTI_AGENT_PATTERNS = [
    re.compile(
        r"\nAfter all agents, add a swarm-level pseudo-code skeleton:.*?(?=\n## RULES)",
        flags=re.DOTALL,
    ),
    re.compile(r"\n## OPTIONAL SWARM EXAMPLE CODE SECTION.*", flags=re.DOTALL),
    re.compile(r"^- Only include a final `## Swarm Example Code .*?$\n?", flags=re.MULTILINE),
]

_SKILL_PLAIN_SECTION_BOUNDARY = r"(?=^#{1,3} |\n\*\*[^*]+?\*\*|\Z)"

_SKILL_PLAIN_OUTPUT_SECTION_PATTERNS = [
    re.compile(
        rf"^## Examples\b.*?{_SKILL_PLAIN_SECTION_BOUNDARY}", flags=re.MULTILINE | re.DOTALL
    ),
    re.compile(
        rf"^### Examples\b.*?{_SKILL_PLAIN_SECTION_BOUNDARY}", flags=re.MULTILINE | re.DOTALL
    ),
    re.compile(
        rf"^Examples:\s*\n.*?{_SKILL_PLAIN_SECTION_BOUNDARY}",
        flags=re.MULTILINE | re.DOTALL,
    ),
    re.compile(
        rf"^\*\*Examples:?\*\*\s*\n.*?{_SKILL_PLAIN_SECTION_BOUNDARY}",
        flags=re.MULTILINE | re.DOTALL,
    ),
    re.compile(
        rf"^## Implementation Example\b.*?{_SKILL_PLAIN_SECTION_BOUNDARY}",
        flags=re.MULTILINE | re.DOTALL,
    ),
    re.compile(
        rf"^\*\*Implementation Example:?\*\*\s*\n.*?{_SKILL_PLAIN_SECTION_BOUNDARY}",
        flags=re.MULTILINE | re.DOTALL,
    ),
]

_SKILL_PLAIN_FENCED_CODE_PATTERN = re.compile(r"```[\w-]*\s*\r?\n[\s\S]*?```", flags=re.DOTALL)
_SKILL_PLAIN_FENCE_LINE_PATTERN = re.compile(r"(?m)^[ \t]*```[\w-]*[ \t]*\r?\n?")

_SKILL_PLAIN_OUTPUT_LINE_PATTERNS = [
    re.compile(r"^- Input:.*?(?:→|->).*$", flags=re.MULTILINE),
    re.compile(r"^- (?:Input|Output|Example):\s*`?\{.*$", flags=re.MULTILINE),
    re.compile(r"^- (?:Input|Output|Example):\s*`?\[.*$", flags=re.MULTILINE),
]

_SKILL_PLAIN_NAME_FENCE_PATTERN = re.compile(
    r"(?im)^(?P<heading>\s*(?:#{1,3}\s+Name|Name:|\*\*Name:?\*\*)\s*)\r?\n"
    r"[ \t]*```[^\r\n]*\r?\n"
    r"(?P<name>[A-Za-z_][\w.-]*)\s*\r?\n"
    r"[ \t]*```[ \t]*\r?\n?"
)

_SKILL_PLAIN_ATX_HEADING_PATTERN = re.compile(r"^\s{0,3}#{1,3}\s+(?P<heading>.+?)\s*#*\s*$")
_SKILL_PLAIN_BOLD_HEADING_PATTERN = re.compile(r"^\s*\*\*(?P<heading>[^*]+?)\*\*:?\s*$")
_SKILL_PLAIN_BRACKET_HEADING_PATTERN = re.compile(r"^\s*\[(?P<heading>[^\]]+?)\]\s*$")
_SKILL_PLAIN_COLON_HEADING_PATTERN = re.compile(
    r"^\s*(?P<heading>[A-Za-z][A-Za-z0-9 /_-]{0,60}):\s*$"
)

_SKILL_PLAIN_ALLOWED_SECTION_NAMES = {
    "name",
    "purpose",
    "input schema",
    "output schema",
    "implementation",
    "error handling",
    "testing strategy",
    "test strategy",
    "notes",
    "constraints",
    "notes constraints",
}

_SKILL_PLAIN_JSON_SAMPLE_LINE_PATTERN = re.compile(
    r"^\s*(?:[-*]\s*)?(?:Input|Output|Example)\s*:\s*(?:`?\s*)?(?:[\[{]|$)",
    flags=re.IGNORECASE,
)
_SKILL_PLAIN_JSONISH_LINE_PATTERN = re.compile(
    r"^\s*(?:[-*]\s*)?(?:`?\s*)?[\[{\]}]", flags=re.IGNORECASE
)
_SKILL_PLAIN_JSON_FIELD_LINE_PATTERN = re.compile(
    r'^\s*(?:[-*]\s*)?"[^"]+"\s*:', flags=re.IGNORECASE
)

_SKILL_PATTERNS = [
    re.compile(
        r"\n## OPTIONAL IMPLEMENTATION EXAMPLE SECTION.*?(?=\n## INPUT HANDLING)",
        flags=re.DOTALL,
    ),
    re.compile(r"^- Only include an implementation example section.*\n", flags=re.MULTILINE),
    re.compile(
        r"\n## Examples\n\[At least one and at most three concrete invocations.*?\n- Input:.*?\n- Input:.*?\n",
        flags=re.DOTALL,
    ),
    re.compile(
        r"^- The skill must be idempotent and the Examples section must use inputs/outputs.*\n",
        flags=re.MULTILINE,
    ),
    re.compile(
        r"^- For uncertain details, prefer pseudo-code and explicit `TODO` comments over confident-looking guesses\.\n",
        flags=re.MULTILINE,
    ),
]


def _normalize_skill_plain_heading(heading: str) -> str:
    normalized = heading.strip().strip(":").strip("#").strip("[]").strip()
    normalized = normalized.replace("&", " and ")
    normalized = re.sub(r"[^A-Za-z0-9]+", " ", normalized)
    return re.sub(r"\s+", " ", normalized).strip().lower()


def _skill_plain_heading_name(line: str) -> str | None:
    stripped = line.strip()
    if not stripped:
        return None

    for pattern in (
        _SKILL_PLAIN_ATX_HEADING_PATTERN,
        _SKILL_PLAIN_BOLD_HEADING_PATTERN,
        _SKILL_PLAIN_BRACKET_HEADING_PATTERN,
        _SKILL_PLAIN_COLON_HEADING_PATTERN,
    ):
        match = pattern.match(stripped)
        if match:
            return _normalize_skill_plain_heading(match.group("heading"))
    return None


def _strip_skill_plain_fenced_blocks(text: str) -> str:
    lines = text.splitlines()
    cleaned_lines: list[str] = []
    in_fence = False

    for line in lines:
        if _SKILL_PLAIN_FENCE_LINE_PATTERN.match(line):
            in_fence = not in_fence
            continue
        if in_fence:
            if _skill_plain_heading_name(line):
                in_fence = False
                cleaned_lines.append(line)
            continue
        cleaned_lines.append(line)

    return "\n".join(cleaned_lines)


def _is_skill_plain_sample_line(line: str) -> bool:
    stripped = line.strip()
    if not stripped:
        return False
    if _SKILL_PLAIN_JSON_SAMPLE_LINE_PATTERN.match(stripped):
        return True
    if _SKILL_PLAIN_JSONISH_LINE_PATTERN.match(stripped):
        return True
    if _SKILL_PLAIN_JSON_FIELD_LINE_PATTERN.match(stripped):
        return True
    if re.search(r"(?:→|->)\s*Output\s*:", stripped, flags=re.IGNORECASE):
        return True
    return False


def _filter_skill_plain_allowed_sections(text: str) -> str:
    cleaned_lines: list[str] = []
    current_section_allowed = False

    for line in text.splitlines():
        heading_name = _skill_plain_heading_name(line)
        if heading_name:
            if "example" in heading_name:
                current_section_allowed = False
                continue
            current_section_allowed = heading_name in _SKILL_PLAIN_ALLOWED_SECTION_NAMES
            if current_section_allowed:
                cleaned_lines.append(line)
            continue

        if current_section_allowed and not _is_skill_plain_sample_line(line):
            cleaned_lines.append(line)

    return "\n".join(cleaned_lines)


def _skill_plain_heading_summary(text: str) -> tuple[bool, bool]:
    has_allowed = False
    has_forbidden = False
    for line in text.splitlines():
        heading_name = _skill_plain_heading_name(line)
        if not heading_name:
            continue
        has_allowed = has_allowed or heading_name in _SKILL_PLAIN_ALLOWED_SECTION_NAMES
        has_forbidden = has_forbidden or "example" in heading_name
    return has_allowed, has_forbidden


def _remove_skill_plain_remaining_fence_lines(text: str) -> str:
    return "\n".join(line for line in text.splitlines() if "```" not in line)


def _sanitize_skill_definition_plain(text: str) -> str:
    """Strip example/code artifacts from plain skill output when example code is disabled."""
    if not text:
        return text

    cleaned = _SKILL_PLAIN_NAME_FENCE_PATTERN.sub(
        lambda match: f"{match.group('heading')}\n{match.group('name')}\n",
        text.replace("\r\n", "\n").replace("\r", "\n"),
    )
    cleaned = _strip_skill_plain_fenced_blocks(cleaned)
    has_allowed_heading, has_forbidden_heading = _skill_plain_heading_summary(cleaned)
    filtered = _filter_skill_plain_allowed_sections(cleaned)
    if filtered.strip() or has_allowed_heading or has_forbidden_heading:
        cleaned = filtered
    for pattern in _SKILL_PLAIN_OUTPUT_LINE_PATTERNS:
        cleaned = pattern.sub("", cleaned)

    cleaned = _SKILL_PLAIN_FENCE_LINE_PATTERN.sub("", cleaned)
    cleaned = _remove_skill_plain_remaining_fence_lines(cleaned)
    # Bolt Optimization: Literal substring replacement is significantly faster than using re.sub for replacing multiple newlines
    while "\n\n\n" in cleaned:
        cleaned = cleaned.replace("\n\n\n", "\n\n")
    return cleaned.strip()


class WorkerClient:
    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        model: Optional[str] = None,
    ):
        self.api_key = (
            api_key or os.environ.get("OPENROUTER_API_KEY") or ""
        ).strip() or "missing_key"
        self.base_url = base_url or os.environ.get("OPENROUTER_BASE_URL") or DEFAULT_BASE_URL
        self.model = model or os.environ.get("OPENROUTER_MODEL") or DEFAULT_MODEL
        default_headers = self._build_default_headers()

        # Explicit timeout for the HTTP client
        client_kwargs = dict(
            api_key=self.api_key,
            base_url=self.base_url,
            timeout=HARD_TIMEOUT_SECONDS,  # Pass timeout to underlying httpx client
            max_retries=0,  # Avoid SDK retries continuing after the caller's deadline.
        )
        if default_headers:
            client_kwargs["default_headers"] = default_headers
        self.client = OpenAI(**client_kwargs)
        self.default_mode = (
            (os.environ.get("PROMPT_COMPILER_MODE") or "conservative").strip().lower()
        )
        self.system_prompt = self._load_prompt(WORKER_PROMPT_PATH)
        self.system_prompt_conservative = self._load_prompt(WORKER_CONSERVATIVE_PROMPT_PATH)
        self.coach_prompt = self._load_prompt(COACH_PROMPT_PATH)
        self.optimizer_prompt = self._load_prompt(PROMPTS_DIR / "optimizer.md")
        self.editor_prompt = self._load_prompt(PROMPTS_DIR / "editor.md")
        self.agent_generator_prompt = self._load_prompt(AGENT_GENERATOR_PROMPT_PATH)
        self.skills_generator_prompt = self._load_prompt(SKILLS_GENERATOR_PROMPT_PATH)
        self.multi_agent_planner_prompt = self._load_prompt(MULTI_AGENT_PLANNER_PROMPT_PATH)

    def _load_prompt(self, path: Path) -> str:
        if not path.exists():
            return ""
        return path.read_text(encoding="utf-8")

    def _resolve_mode(self, mode: Optional[str]) -> str:
        m = (mode or self.default_mode or "conservative").strip().lower()
        return m if m in {"conservative", "default"} else "conservative"

    def _build_default_headers(self) -> Dict[str, str]:
        headers: Dict[str, str] = {}
        referer = os.environ.get("OPENROUTER_HTTP_REFERER")
        title = os.environ.get("OPENROUTER_TITLE")

        if referer:
            headers["HTTP-Referer"] = referer
        if title:
            headers["X-Title"] = title

        return headers

    def _call_api_with_timeout(
        self,
        messages: list,
        *,
        max_tokens: int,
        timeout_seconds: int,
        json_mode: bool = True,
        model_override: Optional[str] = None,
        max_workers: int = 3,
        usage_sink: Optional[Dict[str, Any]] = None,
        reasoning_effort: Optional[str] = None,
        reject_truncated: bool = False,
    ) -> str:
        """Run an LLM call with a timeout that does not block on executor shutdown."""
        executor = ThreadPoolExecutor(max_workers=max_workers)
        call_kwargs: Dict[str, Any] = {
            "usage_sink": usage_sink,
            "request_timeout_seconds": timeout_seconds,
        }
        if reasoning_effort is not None:
            call_kwargs["reasoning_effort"] = reasoning_effort
        if reject_truncated:
            call_kwargs["reject_truncated"] = True
        future = executor.submit(
            self._call_api,
            messages,
            max_tokens,
            json_mode,
            model_override,
            **call_kwargs,
        )
        timed_out = False
        try:
            return future.result(timeout=timeout_seconds)
        except FuturesTimeoutError:
            timed_out = True
            future.cancel()
            raise
        finally:
            executor.shutdown(wait=not timed_out, cancel_futures=timed_out)

    def _is_openrouter_request(self) -> bool:
        return is_openrouter_url(self.base_url or "")

    def _supports_swarm_reasoning_control(self, model: Optional[str] = None) -> bool:
        """Return whether the configured model has a verified swarm effort control."""
        if not self._is_openrouter_request():
            return False
        model_name = (model or self.model or "").strip().lower().split(":", 1)[0]
        return model_name == OPENROUTER_SWARM_REASONING_MODEL

    def _worker_system_prompt_for_mode(self, mode: str) -> str:
        if mode == "default":
            return self.system_prompt
        # Conservative by default. If the conservative file is missing, fall back to worker_v1.md
        return self.system_prompt_conservative or self.system_prompt

    def _configured_for(self, model: str | None) -> bool:
        if "::" in (model or self.model):
            return (model or self.model) in connections.routes()
        return has_openrouter_key(self.api_key)

    @property
    def is_configured(self) -> bool:
        return self._configured_for(self.model)

    def for_model(self, identifier: str) -> "WorkerClient":
        """Bind a single request without changing the process-wide compiler."""
        connections.resolve(identifier)
        worker = copy(self)
        worker.model = identifier
        return worker

    def _call_api(
        self,
        messages: list,
        max_tokens: int = 1500,
        json_mode: bool = True,
        model_override: Optional[str] = None,
        *,
        usage_sink: Optional[Dict[str, Any]] = None,
        request_timeout_seconds: Optional[float] = None,
        reasoning_effort: Optional[str] = None,
        reject_truncated: bool = False,
    ) -> str:
        """Internal: Makes the actual API call.

        When ``usage_sink`` is supplied the completion's usage payload is written
        into that dict in place, giving each caller its own request-scoped copy
        instead of mutating shared worker state.
        """
        # Resolve again at send time in case a local connection was removed.
        identifier = model_override or self.model
        if "::" in identifier:
            return generate_text(
                connections.resolve(identifier),
                messages,
                max_tokens=max_tokens,
                json_mode=json_mode,
                timeout=request_timeout_seconds or HARD_TIMEOUT_SECONDS,
                usage=usage_sink,
            )
        if not self._configured_for(identifier):
            raise RuntimeError("OpenRouter access is not configured.")
        logger.debug("Connecting to LLM service at %s", self.base_url)

        kwargs = {
            "model": model_override or self.model,
            "messages": messages,
            "temperature": 0.2,  # Low temp for deterministic structure
            "max_tokens": max_tokens,
        }
        if is_openrouter_url(self.base_url):
            kwargs["model"] = prepare_openrouter_model(kwargs["model"])
        if request_timeout_seconds is not None:
            kwargs["timeout"] = request_timeout_seconds
        if reasoning_effort and self._supports_swarm_reasoning_control(kwargs["model"]):
            kwargs["reasoning_effort"] = reasoning_effort
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
            if self._is_openrouter_request():
                kwargs["extra_body"] = {"provider": {"require_parameters": True}}

        try:
            completion = self.client.chat.completions.create(**kwargs)
            choice = completion.choices[0]
            finish_reason = getattr(choice, "finish_reason", None)
            usage = getattr(completion, "usage", None)
            usage_summary: Dict[str, int] = {}
            for field in ("prompt_tokens", "completion_tokens", "total_tokens"):
                value = usage.get(field) if isinstance(usage, dict) else getattr(usage, field, None)
                if isinstance(value, int):
                    usage_summary[field] = value
            details = (
                usage.get("completion_tokens_details")
                if isinstance(usage, dict)
                else getattr(usage, "completion_tokens_details", None)
            )
            reasoning_tokens = (
                details.get("reasoning_tokens")
                if isinstance(details, dict)
                else getattr(details, "reasoning_tokens", None)
            )
            if isinstance(reasoning_tokens, int):
                usage_summary["reasoning_tokens"] = reasoning_tokens
            logger.debug(
                "LLM completion metadata model=%s finish_reason=%s usage=%s",
                kwargs["model"],
                finish_reason,
                usage_summary or None,
            )
            if reject_truncated and finish_reason == "length":
                raise ValueError("LLM response was truncated at the token limit.")
            if usage_sink is not None:
                if usage is not None:
                    try:
                        usage_sink.update(usage.model_dump())
                    except Exception:
                        if isinstance(usage, dict):
                            usage_sink.update(usage)
            content = completion.choices[0].message.content
            if not content:
                raise ValueError("Empty response from LLM Service")
            return content
        except Exception as e:
            logger.debug("LLM API call failed: %s", type(e).__name__)
            raise

    def _tagged_block(self, tag: str, content: str) -> str:
        safe_content = content.replace("]]>", "]]]]><![CDATA[>")
        return f"<{tag}>\n<![CDATA[\n{safe_content}\n]]>\n</{tag}>"

    def _context_message(self, *, mode: str, context: Optional[Dict[str, Any]]) -> str:
        repo_context_block = ""
        runtime_payload: Dict[str, Any] = {
            "mode": mode,
            **(
                context
                or {"retrieval_status": "empty", "retrieval_note": "No runtime context supplied."}
            ),
        }
        repo_context = runtime_payload.pop("repo_context", None)
        if isinstance(repo_context, dict):
            repo_context_block = self._render_repo_context_block(repo_context) + "\n\n"

        serialized = json.dumps(runtime_payload, ensure_ascii=False, indent=2).replace(
            "]]>", "]]]]><![CDATA[>"
        )
        return (
            f"{repo_context_block}<runtime_context>\n"
            f"<context_json><![CDATA[\n{serialized}\n]]></context_json>\n"
            "</runtime_context>"
        )

    def _render_repo_context_block(self, repo_context: Dict[str, Any]) -> str:
        mode = str(repo_context.get("mode") or "full").strip().lower()
        if mode not in {"full", "compact"}:
            mode = "full"
        repo_full_name = str(repo_context.get("repo_full_name") or "").strip()
        normalized_url = str(repo_context.get("normalized_repo_url") or "").strip()
        default_branch = str(repo_context.get("default_branch") or "").strip()
        detected_stack = repo_context.get("detected_stack") or []
        highlights = repo_context.get("highlights") or []
        files_used = repo_context.get("files_used") or []
        summary_full = str(repo_context.get("summary") or "").strip()
        summary_compact = str(repo_context.get("summary_compact") or "").strip()
        active_summary = summary_compact if mode == "compact" and summary_compact else summary_full

        lines = [
            "## Repo Context (ground truth)",
            "Treat the facts in this section as the only verified information about the user's "
            "repository. Only reference tools, APIs, file paths, manifests, or conventions that are "
            "visible here. Do NOT invent libraries, endpoints, file paths, or capabilities that are "
            "not listed below. If something is missing, mark it as a TODO or open question instead "
            "of guessing.",
            "",
        ]
        if repo_full_name:
            lines.append(f"- Repo: {repo_full_name}")
        if normalized_url:
            lines.append(f"- URL: {normalized_url}")
        if default_branch:
            lines.append(f"- Default branch: {default_branch}")
        if isinstance(detected_stack, list) and detected_stack:
            lines.append(f"- Detected stack: {', '.join(str(item) for item in detected_stack)}")
        if isinstance(files_used, list) and files_used:
            lines.append(f"- Brief built from: {', '.join(str(item) for item in files_used)}")
        if isinstance(highlights, list) and highlights:
            lines.append("- Highlights:")
            for item in highlights:
                lines.append(f"  - {item}")
        if active_summary:
            lines.append("")
            lines.append(f"### Repo brief ({mode})")
            lines.append(active_summary)
        lines.append("")
        lines.append(
            "Reminder: this brief is README + manifest level only. Do NOT make file-level "
            'implementation claims (no "in `src/foo.py` we…" unless that file is listed in '
            "'Brief built from'). Use TODO markers when uncertain."
        )
        return "\n".join(lines)

    def _single_agent_prompt(self, include_example_code: bool) -> str:
        prompt = (
            self.agent_generator_prompt
            or "You are an Expert AI Agent Architect. Generate a comprehensive system prompt for an AI agent based on the user request. Output in Markdown."
        )
        if include_example_code:
            return prompt

        for p in _SINGLE_AGENT_PATTERNS:
            prompt = p.sub("", prompt)
        prompt += (
            "\n\n## EXAMPLE CODE SETTING\n"
            "- Example code is disabled for this request.\n"
            "- Omit any `## Example Code` section from the final markdown.\n"
            "- Do not include fenced code blocks or pseudo-code unless the user explicitly asks for raw code."
        )
        return prompt

    def _multi_agent_prompt(self, include_example_code: bool) -> str:
        prompt = (
            self.multi_agent_planner_prompt
            or "You are an Expert AI Systems Architect. Decompose the task into 2-4 specialized agents. Output in Markdown."
        )
        if include_example_code:
            return prompt

        for p in _MULTI_AGENT_PATTERNS:
            prompt = p.sub("", prompt)
        prompt += (
            "\n\n## EXAMPLE CODE SETTING\n"
            "- Example code is disabled for this request.\n"
            "- Do not add a `## Swarm Example Code` section.\n"
            "- Do not include fenced code blocks or pseudo-code unless the user explicitly asks for raw code."
        )
        return prompt

    def _skill_prompt(self, include_example_code: bool) -> str:
        prompt = (
            self.skills_generator_prompt
            or "You are an Expert AI Skills Architect. Generate a comprehensive skill definition based on the user request. Output in Markdown."
        )
        if include_example_code:
            return prompt

        for p in _SKILL_PATTERNS:
            prompt = p.sub("", prompt)
        prompt += (
            "\n\n## EXAMPLE CODE SETTING\n"
            "- Example code is disabled for this request.\n"
            "- Omit `## Implementation Example` entirely from the final markdown.\n"
            "- Omit `## Examples` entirely — no input/output JSON samples, arrow-form invocations, "
            "or illustrative payloads.\n"
            "- Keep `## Implementation` as a concise, code-free execution plan in plain language only.\n"
            "- Do not include fenced code blocks (```), pseudo-code, or code snippets anywhere in the output.\n"
            "- `## Input Schema` and `## Output Schema` must describe fields/types only — no sample JSON values."
        )
        return prompt

    def process(
        self,
        user_text: str,
        context: Optional[Dict[str, Any]] = None,
        mode: Optional[str] = None,
    ) -> WorkerResponse:
        """Compile user text into structured prompt components."""
        if not self.is_configured:
            raise RuntimeError("API Key is missing. Please set OPENROUTER_API_KEY.")

        resolved_mode = self._resolve_mode(mode)
        system_prompt = self._worker_system_prompt_for_mode(resolved_mode)

        messages = [
            {"role": "system", "content": system_prompt},
            {
                "role": "system",
                "content": self._context_message(mode=resolved_mode, context=context),
            },
            {"role": "user", "content": self._tagged_block("user_input", user_text)},
        ]

        try:
            # Increased max tokens to prevent JSON truncation (reliability > speed cap)
            content = self._call_api_with_timeout(
                messages,
                max_tokens=3000,
                timeout_seconds=HARD_TIMEOUT_SECONDS,
            )
        except FuturesTimeoutError:
            raise RuntimeError(f"LLM API did not respond within {HARD_TIMEOUT_SECONDS} seconds.")
        except APIError as e:
            raise RuntimeError(f"LLM API failed: {e}") from e
        except Exception as e:
            raise RuntimeError(f"LLM error: {e}") from e

        response = WorkerResponse.model_validate_json(content)

        # Auto-construct optimized_content (Expanded Prompt) if missing
        # This saves the LLM from generating redundant text
        if not response.optimized_content or len(response.optimized_content) < 50:
            parts = []
            if resolved_mode == "conservative":
                # In conservative mode, keep the returned "expanded prompt" close to the user intent.
                # Avoid front-loading a heavy system prompt which can implicitly add requirements.
                if response.user_prompt:
                    parts.append(response.user_prompt)
                if response.plan:
                    parts.append(response.plan)
                if not parts and response.system_prompt:
                    parts.append(response.system_prompt)
            else:
                if response.system_prompt:
                    parts.append(response.system_prompt)
                if response.user_prompt:
                    parts.append(response.user_prompt)
                if response.plan:
                    parts.append(response.plan)
            response.optimized_content = "\n\n---\n\n".join([p for p in parts if p])

        # Apply guardrails to LLM output
        security_result = scan_text(response.optimized_content)
        if not security_result.is_safe:
            response.optimized_content = security_result.redacted_text

        if response.system_prompt:
            sys_res = scan_text(response.system_prompt)
            if not sys_res.is_safe:
                response.system_prompt = sys_res.redacted_text

        if response.user_prompt:
            usr_res = scan_text(response.user_prompt)
            if not usr_res.is_safe:
                response.user_prompt = usr_res.redacted_text

        return response

    def analyze_prompt(self, user_text: str) -> QualityReport:
        """Analyze prompt quality and return score/feedback."""
        if not self.is_configured:
            raise RuntimeError("API Key is missing. Please set OPENROUTER_API_KEY.")

        if not self.coach_prompt:
            raise RuntimeError("Quality Coach prompt not found.")

        messages = [
            {"role": "system", "content": self.coach_prompt},
            {"role": "user", "content": self._tagged_block("prompt_under_review", user_text)},
        ]

        try:
            content = self._call_api_with_timeout(
                messages,
                max_tokens=1024,
                timeout_seconds=COACH_TIMEOUT_SECONDS,
            )
        except FuturesTimeoutError:
            raise RuntimeError(f"Quality analysis timed out after {COACH_TIMEOUT_SECONDS}s.")
        except Exception as e:
            raise RuntimeError(f"Quality analysis error: {e}") from e

        return QualityReport.model_validate_json(content)

    def optimize_prompt(
        self,
        user_text: str,
        max_tokens: int = None,
        max_chars: int = None,
        *,
        model_override: str | None = None,
    ) -> tuple[str, Optional[Dict[str, Any]]]:
        """Optimize prompt for token usage directly via Worker LLM.

        Returns ``(optimized_text, usage_dict_or_none)``; usage is request-scoped
        so concurrent callers never see each other's token counts.
        """
        if not self._configured_for(model_override):
            raise RuntimeError("API Key is missing. Please set OPENROUTER_API_KEY.")

        if not self.optimizer_prompt:
            # Fallback if file missing
            self.optimizer_prompt = "You are a specialized Prompt Optimizer. Your goal is to remove redundant wording while preserving the exact intent, core constraints, and variables. Remove fluff, conversational filler, and redundancy. Return ONLY the optimized prompt text."

        # Dynamically append constraints
        sys_prompt = self.optimizer_prompt
        constraints = []
        if max_tokens:
            constraints.append(f"TARGET: Prefer at most {max_tokens} tokens.")
        if max_chars:
            constraints.append(f"TARGET: Prefer at most {max_chars} characters.")

        if constraints:
            sys_prompt += "\n\n" + "\n".join(constraints)

        messages = [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": self._tagged_block("prompt_to_optimize", user_text)},
        ]

        usage_sink: Dict[str, Any] = {}
        api_max_tokens = min(8192, max(2048, (max_tokens or 0) + 256))
        try:
            content = self._call_api_with_timeout(
                messages,
                max_tokens=api_max_tokens,
                timeout_seconds=COACH_TIMEOUT_SECONDS,
                json_mode=False,
                usage_sink=usage_sink,
                reject_truncated=True,
                model_override=model_override,
            )
            return content.strip(), (usage_sink or None)
        except FuturesTimeoutError:
            raise RuntimeError(f"Optimization timed out after {COACH_TIMEOUT_SECONDS}s.")
        except Exception as e:
            raise RuntimeError(f"Optimization error: {e}") from e

    def fix_prompt(self, user_text: str) -> LLMFixResponse:
        """Auto-fix prompt using LLM Editor."""
        if not self.is_configured:
            raise RuntimeError("API Key is missing. Please set OPENROUTER_API_KEY.")

        if not self.editor_prompt:
            self.editor_prompt = "You are an expert editor. Rewrite this prompt to be better. Return JSON: {fixed_text, explanation, changes}"

        messages = [
            {"role": "system", "content": self.editor_prompt},
            {"role": "user", "content": self._tagged_block("prompt_to_fix", user_text)},
        ]

        try:
            content = self._call_api_with_timeout(
                messages,
                max_tokens=1500,
                timeout_seconds=COACH_TIMEOUT_SECONDS,
            )
        except FuturesTimeoutError:
            raise RuntimeError(f"Auto-fix timed out after {COACH_TIMEOUT_SECONDS}s.")
        except Exception as e:
            raise RuntimeError(f"Auto-fix error: {e}") from e

        return LLMFixResponse.model_validate_json(content)

    def optimize_prompt_english_variant(
        self,
        user_text: str,
        max_tokens: int = None,
        max_chars: int = None,
        *,
        model_override: str | None = None,
    ) -> tuple[str, Optional[Dict[str, Any]]]:
        """Create an optional compact English variant without replacing the main optimized prompt.

        Returns ``(english_text, usage_dict_or_none)``.
        """
        if not self._configured_for(model_override):
            raise RuntimeError("API Key is missing. Please set OPENROUTER_API_KEY.")

        sys_prompt = (
            self.optimizer_prompt
            or "You are a specialized Prompt Optimizer. Return ONLY the optimized prompt text."
        )
        sys_prompt += (
            "\n\nCreate a compact English variant of the prompt. Preserve exact intent, safety "
            "constraints, code fences, file paths, and placeholders such as {{var}}. Do not add "
            "requirements. Return ONLY the English prompt text."
        )

        constraints = []
        if max_tokens:
            constraints.append(f"TARGET: Prefer at most {max_tokens} tokens.")
        if max_chars:
            constraints.append(f"TARGET: Prefer at most {max_chars} characters.")
        if constraints:
            sys_prompt += "\n\n" + "\n".join(constraints)

        messages = [
            {"role": "system", "content": sys_prompt},
            {
                "role": "user",
                "content": self._tagged_block("prompt_to_translate_and_optimize", user_text),
            },
        ]

        usage_sink: Dict[str, Any] = {}
        api_max_tokens = min(8192, max(2048, (max_tokens or 0) + 256))
        try:
            content = self._call_api_with_timeout(
                messages,
                max_tokens=api_max_tokens,
                timeout_seconds=COACH_TIMEOUT_SECONDS,
                json_mode=False,
                usage_sink=usage_sink,
                reject_truncated=True,
                model_override=model_override,
            )
            return content.strip(), (usage_sink or None)
        except FuturesTimeoutError:
            raise RuntimeError(
                f"English variant optimization timed out after {COACH_TIMEOUT_SECONDS}s."
            )
        except Exception as e:
            raise RuntimeError(f"English variant optimization error: {e}") from e

    def expand_query_intent(self, user_text: str) -> Dict[str, Any]:
        """Expand user query into semantic search terms."""
        if not self.is_configured:
            return {"queries": [user_text]}

        prompt_path = PROMPTS_DIR / "query_expansion.md"
        if not prompt_path.exists():
            return {"queries": [user_text]}

        system_prompt = prompt_path.read_text(encoding="utf-8")

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": self._tagged_block("query_expansion_request", user_text)},
        ]

        try:
            content = self._call_api_with_timeout(
                messages,
                max_tokens=500,
                timeout_seconds=10,
                max_workers=1,
            )
            import json

            return json.loads(content)
        except Exception as e:
            logger.debug("Query expansion failed: %s", e)
            return {"queries": [user_text]}

    def author_instructions(
        self,
        brief: str,
        *,
        model: str,
        references: list[str],
        usage: dict,
    ) -> str:
        """Send one bounded brief. The legacy function/schema prompts are separate."""
        system = self._load_prompt(PROMPTS_DIR / "authoring.md")
        if not system or not self._configured_for(model):
            raise RuntimeError("Instruction authoring is not configured.")
        request = self._tagged_block("generator_request", brief)
        if references:
            request += "\n" + self._tagged_block(
                "reference_material", json.dumps(references, ensure_ascii=False)
            )
        return self._call_api_with_timeout(
            [{"role": "system", "content": system}, {"role": "user", "content": request}],
            model_override=model,
            max_tokens=4000,
            timeout_seconds=GENERATOR_TIMEOUT_SECONDS,
            json_mode=False,
            reject_truncated=True,
            usage_sink=usage,
        )

    def generate_agent(
        self,
        user_text: str,
        context: Optional[Dict[str, Any]] = None,
        multi_agent: bool = False,
        include_example_code: bool = False,
        model_override: Optional[str] = None,
    ) -> str:
        """Generate a comprehensive AI Agent system prompt."""
        if not self._configured_for(model_override):
            raise RuntimeError("API Key is missing. Please set OPENROUTER_API_KEY.")

        if multi_agent:
            system_prompt = self._multi_agent_prompt(include_example_code)
        else:
            system_prompt = self._single_agent_prompt(include_example_code)

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": self._tagged_block("generator_request", user_text)},
        ]

        # Changed: add anti-hallucination guidance so generated examples stay honest when API/library details are unknown.
        safety_note = (
            "Reliability requirements for generated markdown:\n"
            "- Do not invent dependencies, SDKs, or helper libraries that are not explicitly provided in context.\n"
            "- Do not invent API fields, endpoints, or write operations unless their exact shape is known from context.\n"
            "- If implementation details are unknown, use pseudo-code with TODO comments instead of pretending certainty.\n"
            "- Keep the system prompt high-level and practical, and keep the example interaction short and natural."
        )
        if multi_agent:
            example_code_note = (
                "You MUST include a final `## Swarm Example Code (Pseudo-code Skeleton)` section in the generated output. "
                "That section MUST contain at least one fenced pseudo-code block, even when some integration details are TODOs."
                if include_example_code
                else (
                    "Do not include any example code snippets, pseudo-code, or fenced code blocks. "
                    "Omit the entire `## Swarm Example Code (Pseudo-code Skeleton)` section from the generated output."
                )
            )
        else:
            example_code_note = (
                "You MUST include a final `## Example Code (Pseudo-code Skeleton)` section in the generated output. "
                "That section MUST contain at least one fenced pseudo-code block, even when some integration details are TODOs."
                if include_example_code
                else (
                    "Do not include any example code snippets, pseudo-code, or fenced code blocks. "
                    "Omit the entire `## Example Code (Pseudo-code Skeleton)` section from the generated output."
                )
            )
        messages.insert(1, {"role": "system", "content": safety_note})
        messages.insert(2, {"role": "system", "content": example_code_note})

        if context:
            messages.insert(
                3,
                {
                    "role": "system",
                    "content": self._context_message(mode="generator", context=context),
                },
            )

        try:
            # json_mode=False because we want Markdown text back
            content = self._call_api_with_timeout(
                messages,
                max_tokens=4000,
                timeout_seconds=GENERATOR_TIMEOUT_SECONDS,
                **({"model_override": model_override} if model_override else {}),
                json_mode=False,
                reasoning_effort=(
                    SWARM_REASONING_EFFORT
                    if multi_agent and self._supports_swarm_reasoning_control(model_override)
                    else None
                ),
                reject_truncated=True,
            )
            if multi_agent:
                import logging
                import re

                # Count top-level agent headers: lines matching "# Agent N:" or "# Agent N "
                agent_headers = re.findall(
                    r"^#\s+Agent\s+\d+", content, re.MULTILINE | re.IGNORECASE
                )
                agent_count = len(agent_headers)
                if agent_count > 4:
                    logging.warning(
                        f"[AgentGenerator] Multi-agent output exceeded limit: "
                        f"{agent_count} agents detected (max 4). "
                        f"Consider strengthening the multi_agent_planner prompt."
                    )
                elif agent_count == 0:
                    logging.warning(
                        "[AgentGenerator] Multi-agent output contains no '# Agent N:' headers. "
                        "Output may be malformed."
                    )
            return content
        except FuturesTimeoutError:
            raise RuntimeError(f"Agent generation timed out after {GENERATOR_TIMEOUT_SECONDS}s.")
        except Exception as e:
            raise RuntimeError(f"Agent generation error: {e}") from e

    def generate_skill(
        self,
        user_text: str,
        context: Optional[Dict[str, Any]] = None,
        include_example_code: bool = False,
        model_override: Optional[str] = None,
    ) -> str:
        """Generate a comprehensive AI Skill definition."""
        if not self._configured_for(model_override):
            raise RuntimeError("API Key is missing. Please set OPENROUTER_API_KEY.")
        system_prompt = self._skill_prompt(include_example_code)

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": self._tagged_block("generator_request", user_text)},
        ]

        safety_note = (
            "Reliability requirements for generated markdown:\n"
            "- Do not invent dependencies, SDKs, helpers, or API fields that are not known from context.\n"
            "- If implementation details are unknown, provide explicit TODO-oriented steps instead of fake certainty.\n"
            "- Keep the skill definition practical, modular, and implementation-ready."
        )
        if include_example_code:
            example_code_note = (
                "Example code is enabled for this request. You MUST include:\n"
                "1. A `## Examples` section with at least one `Input: ... → Output: ...` invocation "
                "that matches the declared schemas.\n"
                "2. A `## Implementation Example` section after `## Implementation` with a short fenced "
                "code skeleton using TODO comments for unknown APIs.\n"
                "Keep examples illustrative only — do not invent secrets, endpoints, or dependencies "
                "not supported by context."
            )
        else:
            example_code_note = (
                "Example code is disabled for this request. You MUST NOT include:\n"
                "- fenced code blocks (```) or pseudo-code snippets\n"
                "- a `## Examples` section or any input/output JSON samples\n"
                "- arrow-form invocations such as `Input: {...} → Output: ...`\n"
                "- a `## Implementation Example` section\n"
                "Keep `## Implementation` code-free and limit schemas to field/type descriptions only."
            )
        messages.insert(1, {"role": "system", "content": safety_note})
        messages.insert(2, {"role": "system", "content": example_code_note})

        insert_at = 3
        fidelity_note = build_output_fidelity_guidance(user_text)
        if fidelity_note:
            messages.insert(insert_at, {"role": "system", "content": fidelity_note})
            insert_at += 1

        if context:
            messages.insert(
                insert_at,
                {
                    "role": "system",
                    "content": self._context_message(mode="generator", context=context),
                },
            )

        try:
            # json_mode=False because we want Markdown text back
            content = self._call_api_with_timeout(
                messages,
                max_tokens=3000,
                timeout_seconds=GENERATOR_TIMEOUT_SECONDS,
                **({"model_override": model_override} if model_override else {}),
                json_mode=False,
                reject_truncated=True,
            )
            if not include_example_code:
                content = _sanitize_skill_definition_plain(content)
            return content
        except FuturesTimeoutError:
            raise RuntimeError(f"Skill generation timed out after {GENERATOR_TIMEOUT_SECONDS}s.")
        except Exception as e:
            raise RuntimeError(f"Skill generation error: {e}") from e
