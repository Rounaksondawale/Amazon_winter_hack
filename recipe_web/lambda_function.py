"""Serve the Andaaz Se web page and its small API from one Lambda Function URL.

The browser uploads the video straight to S3 with a temporary link. That upload starts the
other Lambdas, and this one only reports which files exist so far.

Routes:
  GET  /                     the page (files in web/, put in the zip by build.py)
  GET  /api/example          the finished recipe shown to every visitor
  POST /api/upload           {"size"} -> a temporary upload link
  GET  /api/status?video=    which stage an uploaded video has reached
  GET  /api/result?job=      recipe, audio links and the spoken text

Environment variables:
  BUCKET           default halwavideo
  EXAMPLE_JOB      job shown as the example, e.g. test_2.mp4-1a2b3c4d
  MAX_UPLOAD_MB    default 50. Set it to 0 to switch uploads off
"""
import base64
import json
import mimetypes
import os
import re
import time
import uuid
from pathlib import Path

import boto3
from botocore.config import Config

BUCKET = os.environ.get("BUCKET", "halwavideo")
EXAMPLE_JOB = os.environ.get("EXAMPLE_JOB", "").strip()
MAX_UPLOAD_MB = int(os.environ.get("MAX_UPLOAD_MB", "50"))
WEB = (Path(__file__).resolve().parent / "web").resolve()

s3 = boto3.client("s3", config=Config(signature_version="s3v4"))

# The folders in the order the pipeline fills them
STAGES = ["transcripts", "analysis", "vdoanalysis", "recipes", "audio"]
VIDEO_NAME = re.compile(r"web-\d{10}-[0-9a-f]{8}\.mp4")
JOB_NAME = re.compile(r"[0-9A-Za-z._-]+\.mp4-[0-9a-f]{8}")


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def reply(status, data):
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"},
        "body": json.dumps(data, ensure_ascii=False),
    }


def read_json(key):
    return json.loads(s3.get_object(Bucket=BUCKET, Key=key)["Body"].read())


def start_upload(body):
    if MAX_UPLOAD_MB <= 0:
        raise ApiError(403, "Uploads are switched off.")
    size = body.get("size")
    if not isinstance(size, int) or not 0 < size <= MAX_UPLOAD_MB * 1024 * 1024:
        raise ApiError(400, f"The video must be smaller than {MAX_UPLOAD_MB} MB.")

    # Our own name, because the pipeline cannot find videos with spaces or folders in the name
    video = f"web-{int(time.time())}-{uuid.uuid4().hex[:8]}.mp4"
    form = s3.generate_presigned_post(
        BUCKET, video,
        Fields={"Content-Type": "video/mp4"},
        Conditions=[{"Content-Type": "video/mp4"}, ["content-length-range", 1, MAX_UPLOAD_MB * 1024 * 1024]],
        ExpiresIn=900,
    )
    return {"video": video, "url": form["url"], "fields": form["fields"]}


def find_status(video):
    if not VIDEO_NAME.fullmatch(video):
        raise ApiError(400, "Unknown video.")
    done, job = [], None
    for stage in STAGES:
        found = s3.list_objects_v2(Bucket=BUCKET, Prefix=f"{stage}/{video}-").get("Contents", [])
        # audio.json is written last, after every mp3
        ending = "/audio.json" if stage == "audio" else ".json"
        key = next((o["Key"] for o in found if o["Key"].endswith(ending)), None)
        if not key:
            break
        done.append(stage)
        job = key.split("/")[1].removesuffix(".json")
    return {"done": done, "stages": STAGES, "job": job, "finished": len(done) == len(STAGES)}


def get_result(job):
    if not JOB_NAME.fullmatch(job):
        raise ApiError(404, "No recipe found.")
    try:
        recipe = read_json(f"recipes/{job}.json")
    except Exception as e:
        print(f"[ERROR] recipes/{job}.json: {e}")
        raise ApiError(404, "No recipe found.") from e
    try:
        audio = read_json(f"audio/{job}/audio.json")
    except Exception as e:  # the recipe is still useful without sound
        print(f"[WARNING] audio/{job}/audio.json: {e}")
        audio = {"parts": []}
    for part in audio["parts"]:
        part["url"] = s3.generate_presigned_url(
            "get_object", Params={"Bucket": BUCKET, "Key": f"audio/{job}/{part['file']}"}, ExpiresIn=3600)
    return {"recipe": recipe, "audio": audio}


def serve_file(path):
    file = (WEB / (path.lstrip("/") or "index.html")).resolve()
    if not file.is_relative_to(WEB) or not file.is_file():
        return {"statusCode": 404, "headers": {"Content-Type": "text/plain"}, "body": "Not found"}
    kind = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
    if file.suffix == ".js":
        kind = "text/javascript"
    if kind.startswith("text/"):
        kind += "; charset=utf-8"
    cache = "no-cache" if file.suffix in (".html", ".js") else "public, max-age=3600"
    return {
        "statusCode": 200,
        "headers": {"Content-Type": kind, "Cache-Control": cache, "X-Content-Type-Options": "nosniff"},
        "body": base64.b64encode(file.read_bytes()).decode("ascii"),
        "isBase64Encoded": True,
    }


def lambda_handler(event, context):
    method = event["requestContext"]["http"]["method"]
    path = event.get("rawPath", "/")
    query = event.get("queryStringParameters") or {}
    try:
        if path == "/api/upload" and method == "POST":
            raw = event.get("body") or "{}"
            if event.get("isBase64Encoded"):
                raw = base64.b64decode(raw)
            try:
                body = json.loads(raw)
            except ValueError as e:
                raise ApiError(400, "Bad request.") from e
            return reply(200, start_upload(body if isinstance(body, dict) else {}))
        if method not in ("GET", "HEAD"):
            raise ApiError(405, "Not allowed.")
        if path == "/api/example":
            return reply(200, get_result(EXAMPLE_JOB))
        if path == "/api/status":
            return reply(200, find_status(query.get("video", "")))
        if path == "/api/result":
            return reply(200, get_result(query.get("job", "")))
        if path.startswith("/api/"):
            raise ApiError(404, "Not found.")
        return serve_file(path)
    except ApiError as e:
        return reply(e.status, {"error": str(e)})
    except Exception as e:  # details go to the log, not to the visitor
        print(f"[ERROR] {method} {path}: {type(e).__name__}: {e}")
        return reply(500, {"error": "Something went wrong. Please try again."})
