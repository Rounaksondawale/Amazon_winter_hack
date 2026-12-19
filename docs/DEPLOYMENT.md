# Deployment

How to set up the AWS side of Recipe Lens, and how to fix the errors we have already hit.
The Lambdas are edited in this repo and pasted into the AWS console. **A change in the repo
does not reach AWS until someone pastes it and presses Deploy** (or uploads the zip, for
Lambda 4).

The permissions below are worked out from the code. They were not read from the AWS
account, so compare them with what is really attached to each role.

## Before you start

You need:

- an AWS account where Lambda, S3 and Transcribe work (Bedrock does not, see
  [ROADMAP.md](ROADMAP.md))
- one region for everything. The repo does not record which one the team uses.
- a Google Gemini API key
- Python 3.12 and `pip install uv` on your computer, only to build Lambda 4

Never put API keys, AWS keys or the account ID in code, chat or the repo. Keys go in the
Lambda environment variables.

## 1. The bucket

Create one S3 bucket (the project uses `halwavideo`). Keep it private.

Upload videos to the **top level** of the bucket. A video inside a folder breaks Lambda 3,
because the job name loses the folder. See
[ARCHITECTURE.md](ARCHITECTURE.md#how-files-find-each-other).

The folders `transcripts/`, `results/`, `analysis/`, `vdoanalysis/` and `recipes/` are created
by the pipeline. Create `reference/` yourself only if you use reference photos.

## 2. The four Lambdas

For each Lambda: **Lambda -> Create function -> Author from scratch**, runtime Python.
After creating it, add the trigger, the environment variables and the role permissions.
The table shows what the code needs. The timeout for Lambda 1 is our suggestion, since it
only starts a job and does not wait for it.

| | Lambda 1 | Lambda 2 | Lambda 3 | Lambda 4 |
|---|---|---|---|---|
| Name | `start_transcription` | `transcript_simplify` | `recipe_visual_analysis` | `recipe_agent` |
| Code | [start_transcription/lambda_function.py](../start_transcription/lambda_function.py) | [lambda_function.py](../lambda_function.py) | [visual_analysis/lambda_function.py](../visual_analysis/lambda_function.py) | zip built by [recipe_agent/build.py](../recipe_agent/build.py) |
| Runtime | Python 3.x | Python 3.x | Python 3.x | **Python 3.12, x86_64** |
| S3 trigger: event | object created | object created | object created | object created |
| S3 trigger: prefix | none | `transcripts/` | `analysis/` | `vdoanalysis/` |
| S3 trigger: suffix | `.mp4` | `.json` | `.json` | `.json` |
| Timeout | 30 seconds | 1 minute or more | **15 minutes** | **15 minutes** |
| Environment | none | `GEMINI_API_KEY` | `GEMINI_API_KEY` | `GEMINI_API_KEY` |

Optional environment variables:

| Variable | Lambda | Default | Meaning |
|---|---|---|---|
| `GEMINI_MODEL` | 2, 3, 4 | `gemini-3.8-flash` | Gemini model name |
| `AI_PROVIDER` | 2 | `gemini` | `bedrock` switches Lambda 2 to Bedrock |
| `MODEL_ID` | 2 | `us.anthropic.claude-haiku-5-5` | Bedrock model, used only with `AI_PROVIDER=bedrock` |
| `VIDEO_PREFIX` | 3 | empty (bucket root) | folder that holds the videos |
| `PAD_SECONDS` | 3 | `4` | seconds of video added before and after each sentence |
| `REFERENCE_PREFIX` | 3, 4 | `reference/` | folder with the reference photos |

Memory is not set in the repo. Lambda 4 loads pydantic and the Strands SDK, so raise it
from the 128 MB default. How much it needs has not been measured.

### Permissions (the role of each Lambda)

Lambda creates a role for each function. Add an inline policy with the actions below. Use
your own bucket name. The role also needs CloudWatch logging, which Lambda adds by itself.

| Lambda | Allow |
|---|---|
| 1 | `transcribe:StartTranscriptionJob`, `s3:GetObject` on `<bucket>/*.mp4`, `s3:PutObject` on `<bucket>/transcripts/*` |
| 2 | `s3:GetObject` on `<bucket>/transcripts/*`, `s3:PutObject` on `<bucket>/results/*` and `<bucket>/analysis/*` |
| 3 | `s3:GetObject` on `<bucket>/analysis/*`, `<bucket>/*.mp4` and `<bucket>/reference/*`, `s3:PutObject` on `<bucket>/vdoanalysis/*` |
| 4 | `s3:GetObject` on `<bucket>/vdoanalysis/*`, `<bucket>/analysis/*`, `<bucket>/*.mp4` and `<bucket>/reference/*`, `s3:PutObject` on `<bucket>/recipes/*` |

Example for Lambda 3:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "s3:GetObject",
      "Resource": [
        "arn:aws:s3:::halwavideo/analysis/*",
        "arn:aws:s3:::halwavideo/*.mp4",
        "arn:aws:s3:::halwavideo/reference/*"
      ]
    },
    {
      "Effect": "Allow",
      "Action": "s3:PutObject",
      "Resource": "arn:aws:s3:::halwavideo/vdoanalysis/*"
    }
  ]
}
```

The output folder in the policy must match the code exactly. An earlier test failed because
the policy still allowed `visual/*` while the code wrote to `vdoanalysis/*`.

### S3 triggers

Add each trigger under **Lambda -> Add trigger -> S3**, with event type "All object create
events", and the prefix and suffix from the table. If S3 reports that two configurations
overlap, the `.mp4` trigger for Lambda 1 (no prefix) is the likely cause, because it can
match a key that another trigger also matches. Keep the other three prefixes distinct, and
check the error text before changing anything.

## 3. Building and uploading Lambda 4

Lambda 4 needs packages, so it is deployed as a zip.

```
pip install uv
python recipe_agent/build.py
```

This installs the packages from [recipe_agent/requirements.txt](../recipe_agent/requirements.txt)
for Linux (Python 3.12, x86_64), copies in `lambda_function.py`, Lambda 3's code as
`visual_analysis.py`, and `calibration.json`, and writes `recipe_agent/recipe_agent.zip`.
The zip is about 35 MB, under the 50 MB limit for uploading in the console.

Upload it: **Lambda -> `recipe_agent` -> Code -> Upload from -> .zip file**.

Rebuild and upload again whenever you change any of these: `recipe_agent/lambda_function.py`,
`visual_analysis/lambda_function.py` (Lambda 4 carries its own copy), or `calibration.json`.
The `build/` folder and the zip are generated and are not committed.

## 4. Optional: calibration and reference photos

- **Her usual amounts** go in [recipe_agent/calibration.json](../recipe_agent/calibration.json).
  Rebuild and upload Lambda 4 after editing.
- **Reference photos** go in the bucket's `reference/` folder with a `labels.json`. Lambdas 3
  and 4 read them as soon as their roles allow it. Paste the new Lambda 3 code and upload the
  new Lambda 4 zip once.

How to measure and photograph: [FILMING_AND_MEASURING.md](FILMING_AND_MEASURING.md).

## 5. Run it end to end

1. Upload `halwa_video_4.mp4` (or any `.mp4` with a safe name) to the top level of the bucket.
2. Watch the folders fill in this order: `transcripts/`, `results/` and `analysis/`,
   `vdoanalysis/`, `recipes/`. Lambda 3 and Lambda 4 take the longest, up to several minutes.
3. Read `recipes/<job>.md`, or copy the JSON files into `dashboard/data/`
   ([DASHBOARD.md](DASHBOARD.md)).

If a stage does not start, open **Lambda -> Monitor -> View CloudWatch logs**. A log line
`Skipping <key>` is normal for keys the Lambda is not meant to handle.

### Testing one stage alone

Use **Lambda -> Test** with an S3 event. Change the key to the file the stage should read:

```json
{
  "Records": [
    {
      "s3": {
        "bucket": {"name": "halwavideo"},
        "object": {"key": "analysis/halwa_video_4.mp4-6cf594d6.json"}
      }
    }
  ]
}
```

| Stage | Key to test with |
|---|---|
| Lambda 1 | `halwa_video_4.mp4` |
| Lambda 2 | `transcripts/<job>.json` |
| Lambda 3 | `analysis/<job>.json` |
| Lambda 4 | `vdoanalysis/<job>.json` |

### Watching the video

The bucket is private. [play_video.py](../play_video.py) makes a one-hour link and opens it:

```
python play_video.py halwavideo halwa_video_4.mp4 --region <your-region>
```

The link can also be pasted into the dashboard's video box.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `GEMINI_API_KEY environment variable is not set` | Add it under **Configuration -> Environment variables** on that Lambda. Each Lambda has its own. |
| Lambda 3: `Cannot read video s3://...` | The video is not at `VIDEO_PREFIX` + the job name without its suffix, or the role cannot read it. Check that the video is at the bucket root and that the role allows `*.mp4`. |
| Lambda 3 ran, but saving failed with access denied | The role's policy does not allow `vdoanalysis/*`. |
| Every clip failed with "The read operation timed out" | Gemini took longer than the wait. The current code waits 5 minutes and runs clips in parallel. Make sure the new code is deployed. |
| `Not enough Lambda time left for this clip` | Set the timeout to 15 minutes. |
| Lambda 2 raises `Model skipped sentences` | The model's reply left out a sentence. Run it again. |
| `Gemini reply incomplete: finishReason=...` | The reply was cut or blocked. The `promptFeedback` in the message says why. Run it again. |
| `Gemini returned HTTP 429` or `503` | Gemini is busy or rate limited. The code already retries. Run it again later. |
| Lambda 4: `No module named strands` or `pydantic` | The zip was not uploaded, or was built for the wrong platform. Rebuild with `build.py` and use the Python 3.12, x86_64 runtime. |
| Lambda 4 was updated in the repo but behaves as before | The zip was not rebuilt and uploaded. |
| The recipe has no amounts from `calibration.json` | The zip was not rebuilt after editing the file, or its rows have no `amount`. |
| Bedrock returns HTTP 400 for every model | Account level problem, not the code. Open item, see [ROADMAP.md](ROADMAP.md). |

## Security notes

- Keep the bucket private. Share videos only through short presigned links.
- On Gemini's free tier, Google may use uploaded content to improve its products. Use demo
  videos only.
- Environment variables are readable by anyone who can open the function in the console.
  Moving the key to AWS Secrets Manager is on the [roadmap](ROADMAP.md).
