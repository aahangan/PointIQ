"""The writing model behind the agents.

Configuration (environment, never committed):
  ANTHROPIC_API_KEY   API key for the Anthropic API
  AGENT_MODEL         model id to write with
  AGENT_EFFORT        optional: low | medium | high (default medium)

Every call has a deterministic fallback (the template the agent would use anyway), so
agents keep working, and tests run, with no key configured. Agents only ever produce
drafts for review; nothing written here is sent without a human approving it.
"""
from __future__ import annotations

import logging
import os

log = logging.getLogger("pointiq.agents")


def configured() -> bool:
    return bool(os.environ.get("ANTHROPIC_API_KEY") and os.environ.get("AGENT_MODEL"))


def write(system: str, prompt: str, fallback: str, max_tokens: int = 2000) -> tuple[str, str]:
    """Returns (text, how) where how is 'model' or 'template'."""
    if not configured():
        return fallback, "template"
    try:
        import anthropic
    except ImportError:
        return fallback, "template"
    try:
        client = anthropic.Anthropic()
        response = client.beta.messages.create(
            model=os.environ["AGENT_MODEL"],
            max_tokens=max_tokens,
            system=system,
            messages=[{"role": "user", "content": prompt}],
            output_config={"effort": os.environ.get("AGENT_EFFORT", "medium")},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
    except anthropic.RateLimitError:
        log.warning("model rate limited; using template")
        return fallback, "template"
    except anthropic.APIStatusError as e:
        log.warning("model error %s; using template", e.status_code)
        return fallback, "template"
    except anthropic.APIConnectionError:
        log.warning("model unreachable; using template")
        return fallback, "template"
    if response.stop_reason == "refusal":
        return fallback, "template"
    text = "".join(b.text for b in response.content if b.type == "text").strip()
    return (text or fallback), ("model" if text else "template")
