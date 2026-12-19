"""Read the finished recipe aloud with Amazon Polly: one mp3 for the ingredients and one per step.

Trigger: S3 object created, prefix recipes/, suffix .json
Reads:   recipes/<name>.json
Writes:  audio/<name>/ingredients.mp3, step-1.mp3, ... and audio/<name>/audio.json

Environment variables:
  GEMINI_API_KEY   needed for Hindi speech (without it the audio is in English)
  GEMINI_MODEL     default gemini-3.8-flash
  SPEECH_LANGUAGE  "hi" (default) or "en"
  POLLY_REGION     region for Polly, default: the Lambda's own region
  POLLY_VOICE      default "Kajal" (Indian English and Hindi)
  POLLY_ENGINE     default "neural"; "generative" sounds more natural but is not in every region
"""
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request

import boto3

GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent"
SPEECH_LANGUAGE = os.environ.get("SPEECH_LANGUAGE", "hi").strip().lower()
VOICE = os.environ.get("POLLY_VOICE", "Kajal")
ENGINE = os.environ.get("POLLY_ENGINE", "neural")

s3 = boto3.client("s3")
polly = boto3.client("polly", region_name=os.environ.get("POLLY_REGION") or None)

# Polly reads short unit names badly, so write them out
UNITS = {"tbsp": "tablespoon", "tsp": "teaspoon", "kg": "kilogram", "g": "gram", "ml": "millilitre"}

SYSTEM = """You rewrite lines of a recipe so that an Indian text-to-speech voice can read them aloud in natural, everyday Hinglish.
Write Hindi words in Devanagari. Leave common English cooking words (ghee may be घी, but "cup", "tablespoon", "minute", "medium") in Latin letters.
Keep every ingredient, amount, time and cue. Add nothing. Write numbers as digits.
When a bracket only repeats a name in Hindi, such as "Carrots (gajar)", say the name once.
You get a JSON array of strings. Reply with only a JSON array of strings, the same length and in the same order."""


def spell_units(text):
    return re.sub(r"(?<![A-Za-z])(tbsp|tsp|kg|g|ml)(?![A-Za-z])", lambda m: UNITS[m.group(1)], text)


def sentence(text):
    text = text.strip()
    return text if text.endswith((".", "!", "?")) else text + "."


def build_parts(recipe):
    """Return [(file name, English text)] in the order they should be played."""
    lines = []
    for i in recipe["ingredients"]:
        about = ", approximately" if i.get("needs_check") else ""
        lines.append(sentence(f"{i['name']}: {i['amount']}{about}"))
    parts = [("ingredients", "Ingredients. " + " ".join(lines))]

    for n, step in enumerate(recipe["steps"], 1):
        text = [f"Step {n}."]
        cue = step.get("start_when")
        if cue:  # a cue like "When the milk has reduced" needs no label
            text.append(sentence(cue if cue.lower().startswith(("when", "after", "once")) else f"Start when: {cue}"))
        text.append(sentence(step["instruction"]))
        if step.get("cooking_time"):
            about = "about " if step.get("time_source") == "suggested" else ""
            text.append(sentence(f"Time: {about}{step['cooking_time']}"))
        if step.get("look_for"):
            text.append(sentence(f"Look for: {step['look_for']}"))
        parts.append((f"step-{n}", " ".join(text)))

    return [(name, spell_units(text)) for name, text in parts]


def to_hinglish(texts):
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise RuntimeError("GEMINI_API_KEY environment variable is not set")
    request = urllib.request.Request(
        GEMINI_URL.format(GEMINI_MODEL),
        data=json.dumps({
            "systemInstruction": {"parts": [{"text": SYSTEM}]},
            "contents": [{"role": "user", "parts": [{"text": json.dumps(texts, ensure_ascii=False)}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "thinkingConfig": {"thinkingLevel": "low"},  # a rewrite needs little thought
            },
        }).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
    )
    for attempt in range(1, 4):
        try:
            with urllib.request.urlopen(request, timeout=80) as resp:
                data = json.load(resp)
            break
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 503) or attempt == 3:
                raise RuntimeError(f"Gemini returned HTTP {e.code}: {e.read()[:300]}") from e
        except (TimeoutError, urllib.error.URLError):
            if attempt == 3:
                raise
        print(f"Gemini busy or slow, retrying (attempt {attempt})")
        time.sleep(5 * attempt)

    parts = data["candidates"][0]["content"]["parts"]
    out = json.loads("".join(p.get("text", "") for p in parts if not p.get("thought")))
    if len(out) != len(texts) or not all(isinstance(t, str) and t.strip() for t in out):
        raise ValueError("Gemini did not return one line for every part")
    return out


def in_language(texts):
    """Return (texts, language code) in the language to be spoken."""
    if SPEECH_LANGUAGE == "hi":
        try:
            return to_hinglish(texts), "hi-IN"
        except Exception as e:  # English audio is better than no audio
            print(f"[WARNING] Hindi rewrite failed, speaking English: {e}")
    return texts, "en-IN"


def compare_voices(bucket, job, parts):
    """Say the same short sample in several voices, to choose one by ear."""
    chosen = dict(parts)
    texts, language = in_language([chosen["ingredients"], chosen.get("step-3", parts[-1][1])])
    sample = " ".join(texts)
    # Generative voices are not offered in every region, Mumbai for one
    generative = boto3.client("polly", region_name=os.environ.get("SAMPLE_REGION", "ap-southeast-1"))
    files, errors = [], {}
    for voice, engine in [("Kajal", "neural"), ("Kajal", "generative"),
                          ("Arjun", "generative"), ("Kiara", "generative")]:
        name = f"{voice}-{engine}"
        try:
            audio = (generative if engine == "generative" else polly).synthesize_speech(
                Engine=engine, VoiceId=voice, LanguageCode=language, OutputFormat="mp3", Text=sample,
            )["AudioStream"].read()
        except Exception as e:  # one voice failing should not stop the others
            print(f"[WARNING] {name}: {e}")
            errors[name] = str(e)[:300]
            continue
        key = f"audio/{job}/samples/{name}.mp3"
        s3.put_object(Bucket=bucket, Key=key, Body=audio, ContentType="audio/mpeg")
        files.append(key)
        print(f"Wrote {key}")
    return {"statusCode": 200, "body": json.dumps({"language": language, "files": files, "errors": errors})}


def lambda_handler(event, context):
    record = event["Records"][0]["s3"]
    bucket = record["bucket"]["name"]
    key = urllib.parse.unquote_plus(record["object"]["key"])

    if not (key.startswith("recipes/") and key.endswith(".json")):
        print(f"Skipping {key}")
        return {"statusCode": 200, "body": json.dumps("skipped")}

    job = key.split("/", 1)[1].removesuffix(".json")
    recipe = json.loads(s3.get_object(Bucket=bucket, Key=key)["Body"].read())
    parts = build_parts(recipe)
    if event.get("compare_voices"):  # only in a hand-written test event
        return compare_voices(bucket, job, parts)
    texts, language = in_language([text for _, text in parts])

    saved = []
    for (name, _), text in zip(parts, texts):
        audio = polly.synthesize_speech(
            Engine=ENGINE,
            VoiceId=VOICE,
            LanguageCode=language,
            OutputFormat="mp3",
            Text=text,
        )["AudioStream"].read()
        audio_key = f"audio/{job}/{name}.mp3"
        s3.put_object(Bucket=bucket, Key=audio_key, Body=audio, ContentType="audio/mpeg")
        saved.append({"name": name, "file": f"{name}.mp3", "text": text})
        print(f"Wrote {audio_key}")

    s3.put_object(
        Bucket=bucket,
        Key=f"audio/{job}/audio.json",
        Body=json.dumps(
            {"job": job, "language": language, "parts": saved}, ensure_ascii=False, indent=2
        ).encode("utf-8"),
        ContentType="application/json; charset=utf-8",
    )
    return {"statusCode": 200, "body": json.dumps(f"audio/{job}/audio.json")}
