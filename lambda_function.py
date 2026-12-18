import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request

import boto3

# "gemini" for now; set AI_PROVIDER=bedrock once Bedrock works
AI_PROVIDER = os.environ.get("AI_PROVIDER", "gemini").strip().lower()
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
MODEL_ID = os.environ.get("MODEL_ID", "us.anthropic.claude-haiku-5-5")  # Bedrock
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent"

s3 = boto3.client("s3")

SYSTEM = """You are building a recipe log from a cooking video. You get its transcript as sentences (Hindi mixed with English) with start/end times in seconds. low_confidence_words are words the speech recogniser was unsure about.

For each sentence, decide whether a vision model must look at the video frames, or the text alone is enough to log the recipe.

Frames are needed when the recipe is missing a detail that the video could plausibly show: what something looks like, which ingredient was used, how much was added, or how to tell that a stage is done.

Always set needs_footage to true for these, even if the words seem clear:
- The food visibly changes while cooking (roasting, simmering, reducing, thickening). Ask for its colour, texture and consistency.
- The cook says to cook something without a clear visual sign of when it is done. Ask what it looks like when it is done.
- An amount is vague, such as "थोड़ा सा", or "चम्मच" without saying teaspoon or tablespoon. Ask how much is added.
- The cook points at something or shows it by hand instead of saying it, such as "इतना", "ऐसे", "बस" or "अंदाज़ से". Ask what the hand shows: a pinch, a palmful, a fistful, or how far the pan is filled.
- A number or amount is in low_confidence_words. It is never obvious from context. Ask the vision model to count or estimate it.

Otherwise, frames are not needed when the action, ingredient and amount are already clear, when the sentence is not part of the recipe (intro, sign-off, "follow the channel"), or when a low-confidence word that is not an amount is obvious from context. Use the whole transcript as context.

Make each question specific to the dish and the step. Instead of "What does the halwa look like?", ask "How much milk is still visible, what colour are the carrots, and are the strands still separate?"

Reply with only a JSON array containing exactly one object per sentence:
{"id": 0, "needs_footage": true, "reason": "short English reason", "question": "what the vision model should answer", "frame_times": [1.5]}

When needs_footage is true, give 1 to 3 frame_times in seconds, where the detail is most likely visible. This can be up to 2 seconds after the sentence ends, because the action often follows the words.
When it is false, use null for question and [] for frame_times."""


def make_sentence(sid, words, text):
    return {
        "id": sid,
        "start": words[0]["start"],
        "end": words[-1]["end"],
        "text": text.strip(),
        "min_confidence": min(w["conf"] for w in words),
        "low_confidence_words": [w["word"] for w in words if w["conf"] < 0.5],
    }


def build_sentences(items):
    sentences, words, text = [], [], ""
    for it in items:
        best = it["alternatives"][0]
        content = best["content"]
        if it["type"] == "pronunciation":
            words.append({
                "start": float(it["start_time"]),
                "end": float(it["end_time"]),
                "conf": float(best["confidence"]),
                "word": content,
            })
            text += (" " if text else "") + content
        else:
            text += content
            if content in "।.?!" and words:
                sentences.append(make_sentence(len(sentences), words, text))
                words, text = [], ""

    # Trailing words with no closing punctuation
    if words:
        sentences.append(make_sentence(len(sentences), words, text))
    return sentences


def call_gemini(user_text):
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise RuntimeError("GEMINI_API_KEY environment variable is not set")

    request = urllib.request.Request(
        GEMINI_URL.format(GEMINI_MODEL),
        data=json.dumps({
            "systemInstruction": {"parts": [{"text": SYSTEM}]},
            "contents": [{"role": "user", "parts": [{"text": user_text}]}],
            "generationConfig": {"responseMimeType": "application/json"},
        }).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
    )

    attempts = 3
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(request, timeout=120) as resp:
                data = json.load(resp)
            break
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")
            # Retry only when Gemini is rate limited or temporarily unavailable
            if e.code not in (429, 500, 503) or attempt == attempts:
                raise RuntimeError(f"Gemini returned HTTP {e.code}: {detail}") from e
            print(f"Gemini HTTP {e.code}, retrying (attempt {attempt})")
            time.sleep(5 * attempt)

    candidate = (data.get("candidates") or [{}])[0]
    finish = candidate.get("finishReason")
    print(f"finishReason={finish} usage={data.get('usageMetadata')}")
    if finish != "STOP":
        raise ValueError(
            f"Gemini reply incomplete: finishReason={finish} "
            f"promptFeedback={data.get('promptFeedback')}"
        )
    parts = candidate.get("content", {}).get("parts", [])
    return "".join(p.get("text", "") for p in parts if not p.get("thought"))


def call_bedrock(user_text):
    resp = boto3.client("bedrock-runtime").converse(
        modelId=MODEL_ID,
        system=[{"text": SYSTEM}],
        messages=[{"role": "user", "content": [{"text": user_text}]}],
        inferenceConfig={"maxTokens": 10000},
    )
    print(f"stopReason={resp['stopReason']} usage={resp['usage']}")
    # The reply can also contain thinking blocks, so keep only the text
    blocks = resp["output"]["message"]["content"]
    return "".join(b["text"] for b in blocks if "text" in b)


def ask_llm(sentences):
    if not sentences:
        return {}  # no speech in the video

    fields = ("id", "start", "end", "text", "low_confidence_words")
    payload = [{f: s[f] for f in fields} for s in sentences]
    user_text = json.dumps(payload, ensure_ascii=False)

    if AI_PROVIDER == "gemini":
        text = call_gemini(user_text)
    elif AI_PROVIDER == "bedrock":
        text = call_bedrock(user_text)
    else:
        raise ValueError(f"Unknown AI_PROVIDER: {AI_PROVIDER}")

    match = re.search(r"\[.*\]", text, re.S)
    if not match:
        raise ValueError(f"No JSON array in model reply: {text[:500]}")
    decisions = {int(d["id"]): d for d in json.loads(match.group(0))}

    missing = [s["id"] for s in sentences if s["id"] not in decisions]
    if missing:
        raise ValueError(f"Model skipped sentences: {missing}")
    return decisions


def save_json(bucket, key, data):
    s3.put_object(
        Bucket=bucket,
        Key=key,
        Body=json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8"),
        ContentType="application/json; charset=utf-8",
    )
    print(f"Wrote {key}")


def lambda_handler(event, context):
    record = event["Records"][0]["s3"]
    bucket = record["bucket"]["name"]
    key = urllib.parse.unquote_plus(record["object"]["key"])

    # Only process Transcribe's output JSON
    if not (key.startswith("transcripts/") and key.endswith(".json")):
        print(f"Skipping {key}")
        return {"statusCode": 200, "body": json.dumps("skipped")}

    raw = json.loads(s3.get_object(Bucket=bucket, Key=key)["Body"].read())
    results = raw["results"]
    name = key.split("/", 1)[1]

    # Step 1: simplified transcript
    sentences = build_sentences(results["items"])
    save_json(bucket, f"results/{name}", {
        "job": raw["jobName"],
        "language": results.get("language_code"),
        "text": results["transcripts"][0]["transcript"],
        "sentences": sentences,
    })

    # Step 2: the model decides which sentences need footage
    decisions = ask_llm(sentences)
    out = []
    for s in sentences:
        d = decisions[s["id"]]
        out.append({
            "id": s["id"],
            "start": s["start"],
            "end": s["end"],
            "text": s["text"],
            "low_confidence_words": s["low_confidence_words"],
            "needs_footage": d["needs_footage"],
            "reason": d.get("reason"),
            "question": d.get("question"),
            "frame_times": d.get("frame_times") or [],
        })
    print(f"Needs footage: {[s['id'] for s in out if s['needs_footage']]}")
    save_json(bucket, f"analysis/{name}", {"job": raw["jobName"], "sentences": out})

    return {"statusCode": 200, "body": json.dumps(f"analysis/{name}")}
