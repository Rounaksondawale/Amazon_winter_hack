"""Look at the flagged parts of a cooking video and extract visual recipe details.

Trigger: S3 object created, prefix analysis/, suffix .json
Reads:   analysis/<name>.json and the original video
Writes:  vdoanalysis/<name>.json

Environment variables:
  GEMINI_API_KEY   required
  VIDEO_PREFIX     folder of the original videos, e.g. "videos/" (default: bucket root)
  GEMINI_MODEL     default gemini-3.8-flash
  PAD_SECONDS      seconds added before and after each sentence, default 4
  REFERENCE_PREFIX folder with her labelled reference photos, default "reference/"
"""
import base64
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import boto3

GEMINI_BASE = "https://generativelanguage.googleapis.com"
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
VIDEO_PREFIX = os.environ.get("VIDEO_PREFIX", "")
PAD_SECONDS = float(os.environ.get("PAD_SECONDS", "4"))
FPS = 2  # frames per second Gemini samples from each clip
REPLY_TIMEOUT = 300  # seconds to wait for Gemini to answer about one clip
PARALLEL_CLIPS = 3  # clips analysed at the same time
REFERENCE_PREFIX = os.environ.get("REFERENCE_PREFIX", "reference/")
MAX_REFERENCES = 8  # each photo adds input tokens to every clip, so keep the set small
MAX_REFERENCE_BYTES = 400_000

MIME_TYPES = {
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".avi": "video/avi",
    ".mpeg": "video/mpeg",
    ".mpg": "video/mpg",
    ".3gp": "video/3gpp",
}

IMAGE_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}

s3 = boto3.client("s3")

# Fixed word lists, so that the same look always gets the same word
CONSISTENCY = {
    "liquid": "pours like milk or water",
    "runny": "flows easily, like thin soup",
    "loose": "wet, spreads out flat, no mound",
    "thick": "moves slowly and keeps a soft mound",
    "very_thick": "holds its shape on a spoon and pulls away from the pan",
    "dry": "no moisture, stiff or crumbly",
}
MOISTURE = {
    "dry": "no liquid, surface looks matt",
    "slightly_moist": "damp, no liquid at the edges of the pan",
    "moist": "clearly wet or glossy, no puddles",
    "wet": "liquid collects at the bottom or edges",
    "swimming": "the food sits in liquid",
}
TEXTURE = {
    "smooth": "no lumps or grains",
    "grainy": "fine grains",
    "strands_visible": "separate strands, such as grated carrot",
    "soft": "gives easily",
    "mushy": "broken down and pulpy",
    "firm": "holds its shape when pressed",
    "crisp": "snaps or crunches",
    "sticky": "clings to the spoon or pan",
    "crumbly": "falls apart in pieces",
    "lumpy": "has lumps",
}


def word_lists_text():
    def block(title, words):
        return title + "\n" + "\n".join(f"- {w}: {meaning}" for w, meaning in words.items())

    return (
        'Words for food appearance. Use only these. If two fit, pick the closest. Use "not_visible" '
        "when you cannot see it.\n\n"
        + block("consistency (one word):", CONSISTENCY) + "\n\n"
        + block("moisture (one word):", MOISTURE) + "\n\n"
        + block("texture (a list of words, empty if not visible):", TEXTURE)
    )


SYSTEM = """You extract visual details from short clips of a cooking video so that someone who never saw the video can cook the dish. The speech is Hindi mixed with English. Write every answer in English.

You get one clip, the full transcript for context, the sentence this clip is about, and a question.

The cook often says "थोड़ा सा" or "इतना" and shows the amount by hand. Watch the hands closely: a two or three finger pinch, a palmful, a fistful, a tilt of the bottle, a spoon and how full it is. The action can come before, during or after the words, so match it to the sentence by what is happening, not only by time.

Answer the question first. Then record everything else in the clip that helps the recipe, even if the question and the speaker do not mention it: each ingredient and its form (whole, chopped, slivered, powdered), colours, texture, how wet or dry the food is, visible ghee or oil, bubbling or steam, how full the pan is, cookware, tools, actions, garnish and on-screen text.

Rules:
- Describe colour and texture precisely, for example "deep orange-red, glossy, grated strands still visible", not "looks good".
- Name each dry fruit, nut or spice separately. If you cannot tell which one it is, say what it looks like and put it in "uncertain".
- Only report what is visible in this clip. Use the transcript to understand the clip, not as a source of things you did not see. Amounts are the one exception, see below.
- Amounts: if the cook says an exact amount, use it and set amount_source to "spoken". If the amount is vague, unsaid or shown by hand, give your best estimate in kitchen measures (tsp, tbsp, cup), judged against the spoon, hand, bowl or pan, start it with "about" and set amount_source to "video". Only when you cannot see it, use null for the amount and "unknown" for amount_source.
- If what you see does not match the spoken amount, say so in "uncertain".
- Describe consistency, moisture and texture only with the word lists at the end. Never invent a word.
- If reference photos from her kitchen are given, compare the size of her spoons, bowls and cups, how full they are, and the look of the food with them. List the labels you used in "references_used". If nothing matches, say so in "uncertain".
- Use null or an empty list when something is not visible. Never guess to fill a field.

""" + word_lists_text()


def _text(description):
    return {"type": ["string", "null"], "description": description}


def _list(description):
    return {"type": "array", "items": {"type": "string"}, "description": description}


def _choice(description, words):
    return {"type": "string", "enum": [*words, "not_visible"], "description": description}


def _object(properties):
    return {"type": "object", "properties": properties, "required": list(properties)}


SCHEMA = _object({
    "answer": _text("Direct answer to the question"),
    "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
    "cooking_stage": _text("Stage of the recipe, e.g. roasting, simmering, garnishing"),
    "ingredients": {
        "type": "array",
        "items": _object({
            "name": {"type": "string"},
            "form": _text("e.g. whole, slivered, grated, powdered, liquid"),
            "color": _text("Colour of this ingredient"),
            "estimated_amount": _text("Spoken amount, or an estimate judged by eye"),
            "amount_source": {"type": "string", "enum": ["spoken", "video", "unknown"]},
            "gesture": _text("Hand gesture or tool showing the amount, e.g. three-finger pinch"),
            "role": {
                "type": "string",
                "enum": ["being_added", "already_in_dish", "garnish", "visible_nearby"],
            },
        }),
    },
    "food_appearance": _object({
        "color": _text("Precise colour of the food"),
        "texture": {
            "type": "array",
            "items": {"type": "string", "enum": list(TEXTURE)},
            "description": "Words from the texture list, empty if not visible",
        },
        "consistency": _choice("Word from the consistency list", CONSISTENCY),
        "moisture": _choice("Word from the moisture list", MOISTURE),
        "visible_fat": _text("Ghee or oil on the surface or at the edges"),
        "bubbling_or_steam": _text("Bubbling, simmering or steam"),
    }),
    "actions": _list("What the cook does, in order"),
    "action_timing": {
        "type": "string",
        "enum": ["before_words", "during_words", "after_words", "not_seen"],
        "description": "When the action in the sentence happens compared with the words",
    },
    "cookware_and_tools": _list("Pans, spoons, bowls, lids, stove"),
    "doneness_cues": _list("Visible signs that this stage is done or not yet done"),
    "on_screen_text": _list("Text shown on screen, as written"),
    "description": {
        "type": "string",
        "description": "3 to 5 sentences describing everything useful for the recipe",
    },
    "references_used": _list("Labels of the reference photos you compared with, empty if none"),
    "uncertain": _list("Things that could not be identified for sure"),
})


def gemini_request(url, data=None, headers=None, method=None, attempts=3, timeout=120):
    """Send a request to Gemini and return (headers, parsed JSON body)."""
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise RuntimeError("GEMINI_API_KEY environment variable is not set")
    request = urllib.request.Request(
        url, data=data, headers={"x-goog-api-key": key, **(headers or {})}, method=method
    )
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(request, timeout=timeout) as resp:
                body = resp.read()
                return resp.headers, json.loads(body) if body.strip() else {}
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")
            # Retry only when Gemini is rate limited or temporarily unavailable
            if e.code not in (429, 500, 503) or attempt == attempts:
                raise RuntimeError(f"Gemini returned HTTP {e.code}: {detail}") from e
            print(f"Gemini HTTP {e.code}, retrying (attempt {attempt})")
            time.sleep(10 * attempt)


def upload_video(bucket, key):
    """Stream the video from S3 to Gemini and wait until it can be used."""
    ext = os.path.splitext(key)[1].lower()
    if ext not in MIME_TYPES:
        raise ValueError(f"Unsupported video type {ext!r}: {key}")
    mime = MIME_TYPES[ext]

    try:
        obj = s3.get_object(Bucket=bucket, Key=key)
    except s3.exceptions.ClientError as e:
        raise RuntimeError(
            f"Cannot read video s3://{bucket}/{key}. Check VIDEO_PREFIX and the role's "
            f"s3:GetObject permission. {e}"
        ) from e
    size = str(obj["ContentLength"])

    headers, _ = gemini_request(
        f"{GEMINI_BASE}/upload/v1beta/files",
        data=json.dumps({"file": {"display_name": "recipe-video"}}).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "X-Goog-Upload-Protocol": "resumable",
            "X-Goog-Upload-Command": "start",
            "X-Goog-Upload-Header-Content-Length": size,
            "X-Goog-Upload-Header-Content-Type": mime,
        },
    )
    # One attempt only: the S3 stream cannot be read twice
    _, body = gemini_request(
        headers["x-goog-upload-url"],
        data=obj["Body"],
        headers={
            "Content-Type": mime,
            "Content-Length": size,
            "X-Goog-Upload-Offset": "0",
            "X-Goog-Upload-Command": "upload, finalize",
        },
        method="POST",
        attempts=1,
    )
    file = body["file"]
    print(f"Uploaded {key} ({size} bytes) as {file['name']}")

    deadline = time.time() + 180
    while file.get("state") != "ACTIVE":
        if file.get("state") == "FAILED":
            raise RuntimeError(f"Gemini could not process the video: {file}")
        if time.time() > deadline:
            raise RuntimeError("Gemini took too long to process the video")
        time.sleep(3)
        _, file = gemini_request(f"{GEMINI_BASE}/v1beta/{file['name']}")
    return {"name": file["name"], "uri": file["uri"], "mime": mime}


def delete_video(file):
    try:
        gemini_request(f"{GEMINI_BASE}/v1beta/{file['name']}", method="DELETE")
    except Exception as e:  # Gemini deletes uploads by itself after 48 hours
        print(f"Could not delete {file['name']}: {e}")


reference_parts = []  # her labelled photos as Gemini parts, filled by load_references


def load_references(bucket):
    """Read her labelled reference photos from S3. Without them the clips are still analysed."""
    global reference_parts
    reference_parts = []
    try:
        labels = json.loads(
            s3.get_object(Bucket=bucket, Key=REFERENCE_PREFIX + "labels.json")["Body"].read()
        )["images"]
    except Exception as e:  # no photos yet, or the role cannot read them
        print(f"No reference photos used ({REFERENCE_PREFIX}labels.json): {e}")
        return

    parts = []
    for item in labels:
        if len(parts) >= MAX_REFERENCES * 2:
            print(f"Only the first {MAX_REFERENCES} reference photos are used")
            break
        try:
            name, label = item["file"], item["label"]
            mime = IMAGE_TYPES.get(os.path.splitext(name)[1].lower())
            if not mime:
                raise ValueError("use .jpg, .png or .webp")
            obj = s3.get_object(Bucket=bucket, Key=REFERENCE_PREFIX + name)
            if obj["ContentLength"] > MAX_REFERENCE_BYTES:
                raise ValueError(f"{obj['ContentLength']} bytes is over the {MAX_REFERENCE_BYTES} limit")
            data = base64.b64encode(obj["Body"].read()).decode("ascii")
        except Exception as e:  # skip one bad photo, keep the rest
            print(f"[WARNING] Skipping reference photo {item!r}: {e}")
            continue
        parts += [{"text": f"Reference photo: {label}"}, {"inlineData": {"mimeType": mime, "data": data}}]

    if parts:
        reference_parts = [{"text": (
            "Reference photos from her kitchen follow, each with a label. Use them to judge the size "
            "of her spoons, bowls and cups, how full they are, and what the consistency words mean. "
            "They are not part of the clip. The clip comes after them."
        )}] + parts
        print(f"Using {len(parts) // 2} reference photos")


def analyse_clip(file, sentence, clip_start, clip_end, transcript):
    prompt = (
        f"Full transcript (context only):\n{transcript}\n\n"
        f"This clip covers {clip_start:.1f}s to {clip_end:.1f}s of the video.\n"
        f"Sentence this clip is about: {sentence['text']}\n"
        f"Question: {sentence.get('question') or 'What does this clip show?'}"
    )
    _, data = gemini_request(
        f"{GEMINI_BASE}/v1beta/models/{GEMINI_MODEL}:generateContent",
        data=json.dumps({
            "systemInstruction": {"parts": [{"text": SYSTEM}]},
            "contents": [{"role": "user", "parts": reference_parts + [
                {
                    "fileData": {"fileUri": file["uri"], "mimeType": file["mime"]},
                    "videoMetadata": {
                        "startOffset": f"{clip_start:.2f}s",
                        "endOffset": f"{clip_end:.2f}s",
                        "fps": FPS,
                    },
                },
                {"text": prompt},
            ]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseJsonSchema": SCHEMA,
                "mediaResolution": "MEDIA_RESOLUTION_HIGH",
            },
        }).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        timeout=REPLY_TIMEOUT,
    )

    candidate = (data.get("candidates") or [{}])[0]
    finish = candidate.get("finishReason")
    print(f"sentence={sentence['id']} finishReason={finish} usage={data.get('usageMetadata')}")
    if finish != "STOP":
        raise ValueError(
            f"Gemini reply incomplete: finishReason={finish} "
            f"promptFeedback={data.get('promptFeedback')}"
        )
    parts = candidate.get("content", {}).get("parts", [])
    return json.loads("".join(p.get("text", "") for p in parts if not p.get("thought")))


def analyse_section(file, s, transcript, context):
    clip_start = max(0.0, s["start"] - PAD_SECONDS)
    clip_end = s["end"] + PAD_SECONDS
    section = {
        "id": s["id"],
        "text": s["text"],
        "question": s.get("question"),
        "clip_start": round(clip_start, 2),
        "clip_end": round(clip_end, 2),
        "visual": None,
        "error": None,
    }
    # One bad clip should not lose the results of the others
    started = time.time()
    try:
        # Leave enough time to save the results before the Lambda is stopped
        if context.get_remaining_time_in_millis() / 1000 < REPLY_TIMEOUT + 60:
            raise RuntimeError("Not enough Lambda time left for this clip (set the timeout to 15 minutes)")
        section["visual"] = analyse_clip(file, s, clip_start, clip_end, transcript)
    except Exception as e:
        print(f"[ERROR] sentence {s['id']} after {time.time() - started:.0f}s: {e}")
        section["error"] = str(e)[:500]
    else:
        print(f"sentence {s['id']} done in {time.time() - started:.0f}s")
    return section


def video_key_for(job):
    # "halwa_video_4.mp4-6cf594d6" -> "halwa_video_4.mp4"
    return VIDEO_PREFIX + re.sub(r"-[0-9a-f]{8}$", "", job)


def lambda_handler(event, context):
    record = event["Records"][0]["s3"]
    bucket = record["bucket"]["name"]
    key = urllib.parse.unquote_plus(record["object"]["key"])

    if not (key.startswith("analysis/") and key.endswith(".json")):
        print(f"Skipping {key}")
        return {"statusCode": 200, "body": json.dumps("skipped")}

    analysis = json.loads(s3.get_object(Bucket=bucket, Key=key)["Body"].read())
    sentences = analysis["sentences"]
    flagged = [s for s in sentences if s["needs_footage"]]
    video_key = video_key_for(analysis["job"])
    transcript = "\n".join(f"[{s['start']:.1f}-{s['end']:.1f}s] {s['text']}" for s in sentences)

    sections = []
    if flagged:
        load_references(bucket)
        file = upload_video(bucket, video_key)
        try:
            with ThreadPoolExecutor(max_workers=PARALLEL_CLIPS) as pool:
                def analyse(s):
                    return analyse_section(file, s, transcript, context)

                sections = list(pool.map(analyse, flagged))
                # Give clips that failed (Gemini busy or too slow) a second chance
                failed = [s for s, x in zip(flagged, sections) if x["error"]]
                retried = {x["id"]: x for x in pool.map(analyse, failed)}
                sections = [retried.get(x["id"], x) for x in sections]
        finally:
            delete_video(file)

        if all(x["error"] for x in sections):
            raise RuntimeError(f"Every clip failed. First error: {sections[0]['error']}")

    out_key = f"vdoanalysis/{key.split('/', 1)[1]}"
    s3.put_object(
        Bucket=bucket,
        Key=out_key,
        Body=json.dumps(
            {"job": analysis["job"], "video": video_key, "sections": sections},
            ensure_ascii=False, indent=2,
        ).encode("utf-8"),
        ContentType="application/json; charset=utf-8",
    )
    print(f"Wrote {out_key}")
    return {"statusCode": 200, "body": json.dumps(out_key)}
