"""Unified Multi-Provider Structured AI Client for Solo Travelling.

Primary provider:
- OpenAI `gpt-6.2-sol` via the Responses API (`POST /v1/responses`), placing reusable
  instructions in the initial `developer` message for OpenAI prompt caching, enforcing
  strict JSON Schema outputs (`text.format.type = "json_schema"`), and configuring a
  valid reasoning effort (`low` / `medium` / `high` — never `none`, which GPT-6.2 rejects).
- Automatically falls back to `/v1/chat/completions` for OpenAI-compatible third-party
  gateways that do not expose `/v1/responses`.

Secondary provider:
- Google Gemini via the official `google-genai` SDK (`client.interactions.create`) when
  OpenAI is unconfigured or unavailable.

All providers respect `STA_OFFLINE_EXTERNAL=1` so offline tests stay deterministic and
never make external network calls.
"""

from __future__ import annotations

import copy
import json
import logging
import os
from pathlib import Path
import re
import time
from typing import Any

import httpx

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent / ".env", override=False)
except Exception:
    pass

logger = logging.getLogger("solo_travelling.llm_client")

DEFAULT_OPENAI_MODEL = "gpt-6.2-sol"
DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1"
VALID_GPT62_REASONING_EFFORTS = ("low", "medium", "high", "xhigh", "max")

GEMINI_MODEL_CASCADE = (
    "gemini-4-hydrogen",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
)

# Remember working OpenAI endpoint per (base_url, model) & short cooldown for dead endpoints/models
_WORKING_OPENAI_ENDPOINT: dict[tuple[str, str], str] = {}
_FAILED_TARGET_UNTIL: dict[str, float] = {}
_COOLDOWN_SECONDS = 180.0


def _is_on_cooldown(target_key: str) -> bool:
    until = _FAILED_TARGET_UNTIL.get(target_key)
    if until is None:
        return False
    if time.monotonic() >= until:
        _FAILED_TARGET_UNTIL.pop(target_key, None)
        return False
    return True


def _mark_cooldown(target_key: str, seconds: float = _COOLDOWN_SECONDS) -> None:
    _FAILED_TARGET_UNTIL[target_key] = time.monotonic() + seconds


def _offline_mode_enabled() -> bool:
    return os.environ.get("STA_OFFLINE_EXTERNAL", "").strip().lower() in ("1", "true", "yes")


_PLACEHOLDER_KEY_EXACT = {
    "none",
    "null",
    "undefined",
    "todo",
    "changeme",
    "replace_me",
    "placeholder",
    "your_api_key",
    "your_key_here",
    "your_openai_api_key_here",
    "your_gemini_api_key_here",
    "sk-...",
    "aiza...",
}


def sanitize_api_key(raw: str | None) -> str:
    """Return a clean API key string, or '' when empty or still set to a template placeholder."""
    val = (raw or "").strip().strip('"').strip("'").strip()
    if not val:
        return ""
    low = val.lower()
    if low in _PLACEHOLDER_KEY_EXACT:
        return ""
    if (val.startswith("<") and val.endswith(">")) or val.endswith("..."):
        return ""
    if low.startswith(("your_", "paste_your_", "replace_with_")) or low.endswith(("_api_key_here", "_key_here")):
        return ""
    if re.fullmatch(r"(?:sk-|aiza)?x{3,}", low):
        return ""
    return val


def _openai_api_key() -> str:
    return sanitize_api_key(os.environ.get("OPENAI_API_KEY"))


def _openai_model() -> str:
    return os.environ.get("OPENAI_MODEL", "").strip() or DEFAULT_OPENAI_MODEL


def _openai_base_url() -> str:
    raw = os.environ.get("OPENAI_BASE_URL", "").strip() or DEFAULT_OPENAI_BASE_URL
    return raw.rstrip("/")


def _openai_api_mode() -> str:
    mode = os.environ.get("OPENAI_API_MODE", "auto").strip().lower()
    return mode if mode in ("auto", "responses", "chat_completions") else "auto"


def normalize_reasoning_effort(effort: str | None) -> str:
    """Ensure reasoning effort is valid for GPT-6.2 Sol (rejects 'none')."""
    val = (effort or os.environ.get("OPENAI_REASONING_EFFORT", "low")).strip().lower()
    if val in VALID_GPT62_REASONING_EFFORTS:
        return val
    return "low"


def _gemini_api_key() -> str:
    return (
        sanitize_api_key(os.environ.get("GEMINI_API_KEY"))
        or sanitize_api_key(os.environ.get("GOOGLE_API_KEY"))
    )


def _gemini_candidate_models() -> list[str]:
    configured = os.environ.get("GEMINI_MODEL", "").strip()
    out: list[str] = []
    if configured and not any(dep in configured.lower() for dep in ("1.5", "2.0", "2.5")):
        out.append(configured)
    for m in GEMINI_MODEL_CASCADE:
        if m not in out:
            out.append(m)
    return out


def _provider_order() -> list[str]:
    pref = os.environ.get("AI_PROVIDER", "auto").strip().lower()
    if pref == "openai":
        return ["openai", "gemini"]
    if pref == "gemini":
        return ["gemini", "openai"]
    return ["openai", "gemini"]


def active_ai_config_summary() -> dict[str, Any]:
    """Return safe, secret-free diagnostic info about active AI configuration."""
    has_openai = bool(_openai_api_key())
    has_gemini = bool(_gemini_api_key())
    order = _provider_order()
    primary = "fallback"
    for p in order:
        if p == "openai" and has_openai:
            primary = f"openai:{_openai_model()}"
            break
        if p == "gemini" and has_gemini:
            primary = f"gemini:{_gemini_candidate_models()[0]}"
            break
    return {
        "primary": primary,
        "openai_configured": has_openai,
        "openai_model": _openai_model(),
        "openai_base_url": _openai_base_url(),
        "openai_reasoning_effort": normalize_reasoning_effort(None),
        "gemini_configured": has_gemini,
        "gemini_model": _gemini_candidate_models()[0],
        "offline": _offline_mode_enabled(),
    }


def make_openai_strict_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """Recursively enforce OpenAI Structured Output `strict: true` constraints.

    OpenAI requires every object schema to set `additionalProperties: false` and list
    every property key in `required`. Non-required properties in the caller schema are
    automatically made nullable (`["<type>", "null"]`) if they were not already required.
    """
    node = copy.deepcopy(schema)

    def _walk(obj: Any) -> None:
        if not isinstance(obj, dict):
            return
        node_type = obj.get("type")
        is_object = node_type == "object" or (isinstance(node_type, list) and "object" in node_type)
        if is_object or "properties" in obj:
            props = obj.get("properties")
            if isinstance(props, dict):
                existing_req = set(obj.get("required") or [])
                all_keys = list(props.keys())
                for key, prop_schema in props.items():
                    _walk(prop_schema)
                    if key not in existing_req and isinstance(prop_schema, dict):
                        pt = prop_schema.get("type")
                        if isinstance(pt, str) and pt != "null":
                            prop_schema["type"] = [pt, "null"]
                        elif isinstance(pt, list) and "null" not in pt:
                            prop_schema["type"] = [*pt, "null"]
                obj["required"] = all_keys
            obj["additionalProperties"] = False
        if "items" in obj:
            _walk(obj["items"])
        for branch_key in ("anyOf", "oneOf", "allOf"):
            if isinstance(obj.get(branch_key), list):
                for sub in obj[branch_key]:
                    _walk(sub)

    _walk(node)
    return node


def parse_json_object(raw_text: str) -> dict[str, Any] | None:
    cleaned = (raw_text or "").strip()
    if not cleaned:
        return None
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        m = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if m:
            try:
                parsed = json.loads(m.group(0))
                return parsed if isinstance(parsed, dict) else None
            except Exception:
                return None
    return None


def extract_responses_api_text(body: dict[str, Any]) -> str:
    """Extract output text from an OpenAI `/v1/responses` JSON payload."""
    direct = body.get("output_text")
    if isinstance(direct, str) and direct.strip():
        return direct
    chunks: list[str] = []
    for item in body.get("output") or []:
        if not isinstance(item, dict):
            continue
        for part in item.get("content") or []:
            if not isinstance(part, dict):
                continue
            if part.get("type") in ("output_text", "text") and isinstance(part.get("text"), str):
                chunks.append(part["text"])
    return "\n".join(chunks).strip()


def build_openai_responses_payload(
    *,
    model: str,
    schema_name: str,
    developer_prompt: str,
    user_prompt: str,
    schema: dict[str, Any],
    reasoning_effort: str | None = None,
    max_output_tokens: int = 4096,
) -> dict[str, Any]:
    """Build an OpenAI `/v1/responses` payload following GPT-6.2 best practices:
    - Static instructions in the first `developer` message for prompt caching.
    - Explicit non-`none` reasoning effort.
    - Strict JSON schema formatting under `text.format`.
    """
    safe_name = re.sub(r"[^a-zA-Z0-9_-]", "_", schema_name)[:64] or "structured_response"
    strict_schema = make_openai_strict_schema(schema)
    payload: dict[str, Any] = {
        "model": model,
        "input": [
            {"role": "developer", "content": developer_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "text": {
            "format": {
                "type": "json_schema",
                "name": safe_name,
                "strict": True,
                "schema": strict_schema,
            }
        },
        "max_output_tokens": int(max(512, max_output_tokens)),
    }
    if any(tag in model.lower() for tag in ("gpt-6", "gpt-5", "o1", "o3", "o4")):
        payload["reasoning"] = {"effort": normalize_reasoning_effort(reasoning_effort)}
    return payload


def build_openai_chat_payload(
    *,
    model: str,
    schema_name: str,
    developer_prompt: str,
    user_prompt: str,
    schema: dict[str, Any],
    reasoning_effort: str | None = None,
    max_output_tokens: int = 4096,
    compat_json_object: bool = False,
) -> dict[str, Any]:
    """Fallback payload for OpenAI-compatible gateways exposing `/v1/chat/completions`."""
    safe_name = re.sub(r"[^a-zA-Z0-9_-]", "_", schema_name)[:64] or "structured_response"
    strict_schema = make_openai_strict_schema(schema)
    if compat_json_object:
        return {
            "model": model,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        f"{developer_prompt}\n\n"
                        f"Bắt buộc chỉ trả về duy nhất 1 JSON object hợp lệ khớp đúng schema sau:\n"
                        f"{json.dumps(strict_schema, ensure_ascii=False, separators=(',', ':'))}"
                    ),
                },
                {"role": "user", "content": user_prompt},
            ],
            "response_format": {"type": "json_object"},
            "max_tokens": int(max(512, max_output_tokens)),
        }

    payload: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": developer_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": safe_name,
                "strict": True,
                "schema": strict_schema,
            },
        },
        "max_completion_tokens": int(max(512, max_output_tokens)),
    }
    if any(tag in model.lower() for tag in ("gpt-6", "gpt-5", "o1", "o3", "o4")):
        payload["reasoning_effort"] = normalize_reasoning_effort(reasoning_effort)
    return payload


def _extract_safe_http_error(resp: httpx.Response | None) -> str:
    """Return a concise, secret-redacted error summary from an HTTP error response."""
    if resp is None:
        return ""
    msg = ""
    try:
        data = resp.json()
        err = data.get("error") if isinstance(data, dict) else None
        if isinstance(err, dict):
            code = str(err.get("code") or err.get("type") or "").strip()
            detail = str(err.get("message") or "").strip()
            msg = f"{code}: {detail}" if code else detail
        elif isinstance(data, dict) and data.get("message"):
            msg = str(data.get("message"))
    except Exception:
        msg = (resp.text or "").strip()
    msg = re.sub(r"sk-[A-Za-z0-9_-]{8,}", "sk-***", msg)
    msg = re.sub(r"\s+", " ", msg).strip()
    return msg[:220]


def _call_openai_json(
    *,
    schema_name: str,
    developer_prompt: str,
    user_prompt: str,
    schema: dict[str, Any],
    reasoning_effort: str | None = None,
    timeout: float = 25.0,
    max_output_tokens: int = 4096,
    deadline: float | None = None,
) -> tuple[dict[str, Any] | None, str | None]:
    api_key = _openai_api_key()
    if not api_key:
        return None, None

    model = _openai_model()
    base_url = _openai_base_url()
    mode = _openai_api_mode()
    provider_key = f"openai:{base_url}:{model}"
    if _is_on_cooldown(provider_key):
        return None, None

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    org_id = os.environ.get("OPENAI_ORG_ID", "").strip()
    proj_id = os.environ.get("OPENAI_PROJECT_ID", "").strip()
    if org_id:
        headers["OpenAI-Organization"] = org_id
    if proj_id:
        headers["OpenAI-Project"] = proj_id

    if mode == "responses":
        attempts = ["responses"]
    elif mode == "chat_completions":
        attempts = ["chat_completions", "chat_completions_compat"]
    else:
        attempts = ["responses", "chat_completions", "chat_completions_compat"]
        remembered = _WORKING_OPENAI_ENDPOINT.get((base_url, model))
        if remembered in attempts:
            attempts = [remembered, *[ep for ep in attempts if ep != remembered]]

    effective_deadline = deadline if deadline is not None else (time.monotonic() + max(6.0, timeout))
    remaining_init = max(4.0, effective_deadline - time.monotonic())
    with httpx.Client(timeout=min(max(6.0, timeout), remaining_init)) as client:
        for ep in attempts:
            remaining = effective_deadline - time.monotonic()
            if remaining < 2.5:
                break
            per_req_timeout = max(3.0, min(timeout, remaining))
            try:
                if ep == "responses":
                    payload = build_openai_responses_payload(
                        model=model,
                        schema_name=schema_name,
                        developer_prompt=developer_prompt,
                        user_prompt=user_prompt,
                        schema=schema,
                        reasoning_effort=reasoning_effort,
                        max_output_tokens=max_output_tokens,
                    )
                    resp = client.post(
                        f"{base_url}/responses",
                        headers=headers,
                        json=payload,
                        timeout=per_req_timeout,
                    )
                    if resp.status_code in (404, 405) and mode == "auto":
                        logger.info("OpenAI gateway does not expose /responses (HTTP %s); trying /chat/completions.", resp.status_code)
                        continue
                    resp.raise_for_status()
                    body = resp.json()
                    raw_text = extract_responses_api_text(body)
                else:
                    payload = build_openai_chat_payload(
                        model=model,
                        schema_name=schema_name,
                        developer_prompt=developer_prompt,
                        user_prompt=user_prompt,
                        schema=schema,
                        reasoning_effort=reasoning_effort,
                        max_output_tokens=max_output_tokens,
                        compat_json_object=(ep == "chat_completions_compat"),
                    )
                    resp = client.post(
                        f"{base_url}/chat/completions",
                        headers=headers,
                        json=payload,
                        timeout=per_req_timeout,
                    )
                    resp.raise_for_status()
                    body = resp.json()
                    choices = body.get("choices") or []
                    msg = (choices[0].get("message") or {}) if choices else {}
                    content = msg.get("content")
                    raw_text = content if isinstance(content, str) else ""

                parsed = parse_json_object(raw_text)
                if parsed is not None:
                    if mode == "auto":
                        _WORKING_OPENAI_ENDPOINT[(base_url, model)] = ep
                    return parsed, model
                logger.warning("OpenAI %s (%s) returned non-JSON content.", ep, model)
            except httpx.HTTPStatusError as exc:
                status_code = exc.response.status_code if exc.response is not None else 0
                safe_detail = _extract_safe_http_error(exc.response)
                logger.warning(
                    "OpenAI %s (%s @ %s) HTTP %s%s",
                    ep,
                    model,
                    base_url,
                    status_code,
                    f" — {safe_detail}" if safe_detail else "",
                )
                if status_code in (401, 403):
                    _mark_cooldown(provider_key, 120.0)
                    break
                if status_code in (400, 404, 405, 422):
                    continue
                break
            except httpx.TimeoutException:
                logger.warning("OpenAI %s (%s) timed out after %.1fs", ep, model, per_req_timeout)
                break
            except Exception as exc:
                logger.warning("OpenAI %s (%s) error: %s", ep, model, type(exc).__name__)
                if ep != attempts[-1]:
                    continue
                break
    return None, None


def _call_gemini_json(
    *,
    developer_prompt: str,
    user_prompt: str,
    schema: dict[str, Any],
    timeout: float = 18.0,
    deadline: float | None = None,
) -> tuple[dict[str, Any] | None, str | None]:
    api_key = _gemini_api_key()
    if not api_key:
        return None, None
    try:
        from google import genai
        from google.genai import types
    except Exception:
        return None, None

    effective_deadline = deadline if deadline is not None else (time.monotonic() + max(5.0, timeout))
    for model in _gemini_candidate_models():
        remaining = effective_deadline - time.monotonic()
        if remaining < 2.5:
            break
        model_key = f"gemini:{model}"
        if _is_on_cooldown(model_key):
            continue
        req_timeout = max(3.0, min(timeout, remaining))
        try:
            client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(timeout=int(req_timeout * 1000)),
            )
            interaction = client.interactions.create(
                model=model,
                system_instruction=developer_prompt,
                input=user_prompt,
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema,
                },
            )
            text = getattr(interaction, "output_text", None) or ""
            parsed = parse_json_object(text)
            if parsed is not None:
                return parsed, model
        except Exception as exc:
            err_name = type(exc).__name__
            err_msg = str(exc).lower()
            logger.warning("Gemini call failed on %s: %s", model, err_name)
            if any(k in err_msg for k in ("404", "not found", "403", "api_key", "permission")):
                _mark_cooldown(model_key, 300.0)
            continue
    return None, None


def call_structured_json(
    *,
    schema_name: str,
    developer_prompt: str,
    user_prompt: str,
    schema: dict[str, Any],
    reasoning_effort: str | None = None,
    timeout: float = 25.0,
    max_output_tokens: int = 4096,
) -> tuple[dict[str, Any] | None, dict[str, Any]]:
    """Invoke the highest-priority configured LLM within a strict overall wall-clock budget.

    Falls through `openai (gpt-6.2-sol)` -> `gemini` -> `(None, fallback_meta)`.
    """
    t0 = time.monotonic()
    if _offline_mode_enabled():
        return None, {"provider": "fallback", "model": "offline", "latency_ms": 0}

    total_budget = max(4.5, float(timeout))
    deadline = t0 + total_budget
    providers = _provider_order()
    has_both = bool(_openai_api_key()) and bool(_gemini_api_key())

    for idx, provider in enumerate(providers):
        remaining = deadline - time.monotonic()
        if remaining < 2.5:
            break
        # Reserve a quick fallback slice for secondary provider when both are configured
        if has_both and idx == 0 and remaining > 8.0:
            provider_deadline = min(deadline, time.monotonic() + max(6.0, total_budget * 0.72))
        else:
            provider_deadline = deadline

        if provider == "openai":
            parsed, model = _call_openai_json(
                schema_name=schema_name,
                developer_prompt=developer_prompt,
                user_prompt=user_prompt,
                schema=schema,
                reasoning_effort=reasoning_effort,
                timeout=max(3.0, provider_deadline - time.monotonic()),
                max_output_tokens=max_output_tokens,
                deadline=provider_deadline,
            )
            if parsed is not None and model:
                return parsed, {
                    "provider": "openai",
                    "model": model,
                    "latency_ms": int((time.monotonic() - t0) * 1000),
                }
        elif provider == "gemini":
            parsed, model = _call_gemini_json(
                developer_prompt=developer_prompt,
                user_prompt=user_prompt,
                schema=schema,
                timeout=min(14.0, max(3.0, provider_deadline - time.monotonic())),
                deadline=provider_deadline,
            )
            if parsed is not None and model:
                return parsed, {
                    "provider": "gemini",
                    "model": model,
                    "latency_ms": int((time.monotonic() - t0) * 1000),
                }

    return None, {
        "provider": "fallback",
        "model": "heuristic",
        "latency_ms": int((time.monotonic() - t0) * 1000),
    }
