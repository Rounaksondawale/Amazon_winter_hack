"""Single entry point for AI calls: ask(prompt) -> str.

Environment variables:
  AI_PROVIDER       "gemini" (default) or "bedrock"
  GEMINI_API_KEY    required for gemini
  GEMINI_MODEL      default: gemini-3.8-flash
  BEDROCK_MODEL_ID  required for bedrock (model or inference profile ID)

Gemini is called over plain HTTPS so this file runs in AWS Lambda without
extra packages. boto3 is already included in the Lambda Python runtime.

Try it: python ai.py "Say hello"
"""
import json
import os
import sys
import urllib.error
import urllib.request

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class AIError(RuntimeError):
    """The AI provider rejected the request or returned no text."""


def ask(prompt, system=None):
    provider = os.environ.get("AI_PROVIDER", "gemini").strip().lower()
    if provider == "gemini":
        return _ask_gemini(prompt, system)
    if provider == "bedrock":
        return _ask_bedrock(prompt, system)
    raise AIError(f"Unknown AI_PROVIDER {provider!r}: use 'gemini' or 'bedrock'")


def _require_env(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise AIError(f"{name} is not set")
    return value


def _ask_gemini(prompt, system):
    key = _require_env("GEMINI_API_KEY")
    model = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")

    body = {"contents": [{"role": "user", "parts": [{"text": prompt}]}]}
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}

    request = urllib.request.Request(
        GEMINI_URL.format(model=model),
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
    )
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            data = json.load(response)
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")
        raise AIError(f"Gemini returned HTTP {e.code}: {detail}") from e
    except (urllib.error.URLError, TimeoutError) as e:
        raise AIError(f"Could not reach Gemini: {e}") from e

    candidates = data.get("candidates") or [{}]
    parts = candidates[0].get("content", {}).get("parts", [])
    text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
    if not text:
        reason = candidates[0].get("finishReason") or data.get("promptFeedback")
        raise AIError(f"Gemini returned no text (reason: {reason})")
    return text


def _ask_bedrock(prompt, system):
    import boto3
    from botocore.exceptions import BotoCoreError, ClientError

    kwargs = {
        "modelId": _require_env("BEDROCK_MODEL_ID"),
        "messages": [{"role": "user", "content": [{"text": prompt}]}],
    }
    if system:
        kwargs["system"] = [{"text": system}]
    try:
        response = boto3.client("bedrock-runtime").converse(**kwargs)
    except (BotoCoreError, ClientError) as e:
        raise AIError(f"Bedrock call failed: {e}") from e

    content = response["output"]["message"]["content"]
    text = "".join(block.get("text", "") for block in content)
    if not text:
        raise AIError(f"Bedrock returned no text (reason: {response.get('stopReason')})")
    return text


if __name__ == "__main__":
    try:
        print(ask(" ".join(sys.argv[1:]) or "Say hello in one sentence."))
    except AIError as e:
        sys.exit(f"Error: {e}")
