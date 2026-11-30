"""The only file that talks to a model provider (through LiteLLM)."""
import json
import logging
import re
from contextvars import ContextVar

from .config import PROVIDERS, Settings, get_settings
from .errors import fail

log = logging.getLogger("aftershock")

# Providers where we ask for a JSON object through response_format.
JSON_MODE = {"gemini", "openai", "ollama"}


def _litellm():
    import litellm  # imported lazily so the app starts fast and tests never need it

    litellm.suppress_debug_info = True
    # Newer models refuse some settings (for example a fixed temperature). Drop what a
    # model does not accept instead of failing the whole request.
    litellm.drop_params = True
    return litellm


def _model_name(s: Settings, model: str) -> str:
    prefix = PROVIDERS[s.provider][0]
    return model if model.startswith(prefix) else prefix + model


def _auth(s: Settings) -> dict:
    if s.provider == "ollama":
        return {"api_base": s.ollama_url}
    return {"api_key": s.api_key}


def require_configured(s: Settings | None = None) -> Settings:
    s = s or get_settings()
    if not s.configured:
        raise fail(503, "no_provider",
                   f"No model provider is configured. Add {s.key_var} to .env, or pick a saved proposal.")
    return s


# The model that produced the latest answer in this request (it can be the stand-in).
_answered: ContextVar[str | None] = ContextVar("answered", default=None)
# HTTP statuses that mean "the provider is struggling", not "the request is wrong".
BUSY_STATUS = {429, 500, 502, 503, 504, 529}
BUSY_NAMES = ("Timeout", "ServiceUnavailable", "RateLimit", "InternalServer", "Overloaded")


def answered_by() -> str | None:
    return _answered.get()


def forget_answer() -> None:
    _answered.set(None)


def is_busy(exc: Exception) -> bool:
    """True when another model could still answer: overload, rate limit or a timeout."""
    name = type(exc).__name__
    return getattr(exc, "status_code", None) in BUSY_STATUS or any(part in name for part in BUSY_NAMES)


def _ask(litellm, s: Settings, model: str, system: str, user: str) -> str:
    kwargs = dict(
        model=_model_name(s, model),
        messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
        temperature=0.3,
        timeout=s.timeout,
        **_auth(s),
    )
    if s.provider in JSON_MODE:
        kwargs["response_format"] = {"type": "json_object"}
    reply = litellm.completion(**kwargs)
    _answered.set(model)
    return reply.choices[0].message.content or ""


def complete(system: str, user: str, fast: bool = False) -> str:
    """One model call that should return JSON text. Raises an HTTPException with a plain message.

    fast=True asks the quick model first. Either way, if the chosen model is overloaded or too
    slow, the other one is tried once before giving up.
    """
    s = require_configured()
    litellm = _litellm()
    first = s.fast_model if fast and s.fast_model else s.model
    other = s.model if first != s.model else s.fast_model
    try:
        return _ask(litellm, s, first, system, user)
    except Exception as exc:  # LiteLLM raises many provider-specific types
        if not other or not is_busy(exc):
            raise explain(exc, s) from exc
        log.warning("%s is busy (%s); asking %s instead", first, type(exc).__name__, other)
    try:
        return _ask(litellm, s, other, system, user)
    except Exception as exc:
        raise explain(exc, s) from exc


def explain(exc: Exception, s: Settings) -> Exception:
    """Turn a provider error into one plain sentence a non-technical person can act on."""
    name = type(exc).__name__
    status = getattr(exc, "status_code", None)
    if "Authentication" in name or "PermissionDenied" in name:
        return fail(502, "bad_key", f"The provider rejected the API key. Check {s.key_var or 'the key'} in .env, or pick a saved proposal.")
    if "RateLimit" in name:
        return fail(429, "rate_limited", "The provider is rate limiting requests. Wait a minute and try again, or pick a saved proposal.")
    if "Timeout" in name:
        return fail(504, "timeout", "The model took too long to answer. Try again, or pick a saved proposal.")
    if s.provider != "ollama" and ("ServiceUnavailable" in name or "Overloaded" in name or status in (503, 529)):
        return fail(503, "busy", "The model is overloaded at the provider right now. Wait a minute and try again, or pick a saved proposal.")
    if "Connection" in name or "ServiceUnavailable" in name:
        where = f"Ollama at {s.ollama_url}. Start Ollama" if s.provider == "ollama" else "the model provider. Check your internet connection"
        return fail(502, "unreachable", f"Could not reach {where}, or pick a saved proposal.")
    if "NotFound" in name and s.provider == "ollama":
        return fail(502, "model_missing", f"Ollama does not have the model {s.model}. Run: ollama pull {s.model}")
    log.warning("model call failed: %s: %s", name, exc)
    return fail(502, "model_error", "The model provider returned an error. Try again, or pick a saved proposal.")


def embed(texts: list[str]) -> list[list[float]]:
    """Embeddings from the active provider. Raises on any problem (the caller falls back)."""
    s = get_settings()
    if not s.embed_model or not s.configured:
        raise RuntimeError("this provider has no embeddings available")
    prefix = "ollama/" if s.provider == "ollama" else PROVIDERS[s.provider][0]
    model = s.embed_model if s.embed_model.startswith(prefix) else prefix + s.embed_model
    reply = _litellm().embedding(model=model, input=texts, timeout=s.timeout, **_auth(s))
    return [row["embedding"] for row in reply.data]


def embeddings_available() -> bool:
    s = get_settings()
    return bool(s.embed_model) and s.configured


def extract_json(text: str) -> dict:
    """Parse model output defensively: strip code fences, take the outermost {...} object."""
    text = re.sub(r"```(?:json)?", "", text or "")
    start = text.find("{")
    if start < 0:
        raise ValueError("no JSON object found")
    depth, in_str, esc = 0, False, False
    for i in range(start, len(text)):
        ch = text[i]
        if in_str:
            esc = (ch == "\\") and not esc
            if ch == '"' and not esc:
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return json.loads(text[start:i + 1])
    raise ValueError("JSON object is not closed")
