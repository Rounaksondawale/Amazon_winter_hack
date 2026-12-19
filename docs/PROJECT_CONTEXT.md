# Project context: recipe extraction from cooking videos

Read this before working on the project. It records what has been built, how it is
deployed and what is still open, as of 2026-12-20. Facts marked "unconfirmed" have not
been checked in AWS. The other documents go deeper: [ARCHITECTURE.md](ARCHITECTURE.md),
[DEPLOYMENT.md](DEPLOYMENT.md), [RECIPE_AGENT.md](RECIPE_AGENT.md),
[DASHBOARD.md](DASHBOARD.md), [ROADMAP.md](ROADMAP.md).

## Goal

Turn a cooking video (Hindi mixed with English) into a complete written recipe. Speech
gives most of the steps, but some details are only visible on screen: which dry fruits were
added, how much, what colour and texture the food has at each stage. The pipeline finds
those moments and asks a vision model to look at only those parts of the video, because
analysing a whole video is slow and costs more. An agent then combines words and video into
a recipe for a first-time cook.

## Constraints and decisions

- **Hackathon:** Amazon winter hackathon. The team wants Amazon Bedrock as the model
  provider in the final version.
- **Bedrock is blocked.** Every Bedrock model returns HTTP 400, including Amazon Nova Lite in
  the console playground. That points to an account-level problem (likely an AWS restriction
  on the account), not the code or IAM. The exact error text was never captured. The Bedrock
  "model access" page is retired: models are enabled on first use. Unresolved. See
  [ROADMAP.md](ROADMAP.md#2-amazon-bedrock) for the next step.
- **Google Gemini is the temporary model for the MVP**, decided by the team. Model:
  `gemini-3.8-flash`. Lambdas 2 and 3 call it over plain HTTPS with Python's standard
  library, so they need no extra packages. Lambda 4 uses the Strands Agents SDK. The key is
  in the `GEMINI_API_KEY` environment variable. Free-tier content can be used by Google to
  improve its products, so use demo videos only.
- **Lambda 2 keeps a switch back to Bedrock** (`AI_PROVIDER=bedrock`). Lambdas 3 and 4 are
  Gemini only.
- **The team is new to AWS.** Give console steps one screen at a time.
- **Lambdas are pasted into the console by hand.** There is no deployment script.
- **Numbering.** The Lambdas are numbered 1 to 4 in pipeline order. Older notes and the
  dashboard's stage cards call the transcript analysis "Lambda 1" and the visual analysis
  "Lambda 2". See [ARCHITECTURE.md](ARCHITECTURE.md#naming).

## Pipeline

All data is in one S3 bucket, `halwavideo`. Region: unconfirmed.

```
halwa_video_4.mp4                (bucket root)
   | S3 event -> Lambda 1 (start_transcription) -> Amazon Transcribe
   v
transcripts/<job>.json           Transcribe output
   | S3 event -> Lambda 2
   v
results/<job>.json               clean sentences with timings
analysis/<job>.json              which sentences need the video
   | S3 event (prefix analysis/, suffix .json) -> Lambda 3
   v
vdoanalysis/<job>.json           visual details per flagged sentence
   | S3 event (prefix vdoanalysis/, suffix .json) -> Lambda 4
   v
recipes/<job>.json and .md       the finished recipe
```

The job name is the video file name plus a suffix, for example `halwa_video_4.mp4-6cf594d6`.
Lambda 3 removes the `-xxxxxxxx` suffix to find the video, so **videos must be at the top
level of the bucket**.

## Components

### Lambda 1: start_transcription

- **Code:** `start_transcription/lambda_function.py`. AWS function name unconfirmed.
- **Trigger:** S3 object created, suffix `.mp4` (unconfirmed). It skips keys under
  `transcripts/` and anything that is not `.mp4`.
- **Does:** starts a Transcribe job with automatic language identification, input the video,
  output `transcripts/<job>.json`.
- **Status:** code in the repo. Not confirmed in AWS. Earlier notes said how the job was
  started was not in the repo; this Lambda is that missing step.

### Lambda 2: transcript analysis

- **Code:** `lambda_function.py` (repo root). AWS function name probably `transcript_simplify`
  (inferred from its role name; unconfirmed).
- **Trigger:** S3 object created under `transcripts/` (the code skips other keys).
- **What it does:**
  1. Joins Transcribe's word list into sentences, splitting on `।` `.` `?` `!`. Each sentence
     keeps start and end time, lowest word confidence and the words with confidence below 0.5.
  2. Saves them to `results/<job>.json`.
  3. Sends all sentences in one request. The model returns, per sentence, `needs_footage`,
     `reason`, `question` and 1 to 3 `frame_times`.
  4. Saves the decisions to `analysis/<job>.json`.
- **Prompt:** also flags steps where the food visibly changes, cooking steps with no clear
  sign of being done, vague or hand-shown amounts, and numbers the recogniser was unsure of.
- **Environment:** `GEMINI_API_KEY`; optional `AI_PROVIDER` (`gemini` default or `bedrock`),
  `GEMINI_MODEL`, `MODEL_ID` (Bedrock, default `us.anthropic.claude-haiku-5-5`).
- **Role:** `transcript_simplify-role-...` with `bedrock_analysis_access`,
  `HalwavideoTranscriptPolicy` and a generated Lambda logging policy.
- **Status:** working with Gemini on 2026-12-18. On `halwa_video_4` it flagged 2 of 17
  sentences: the halwa's appearance (sentence 9) and which dry fruits were added (sentence
  14). That run used the earlier prompt. The current prompt has not been run in AWS
  (unconfirmed).

### Lambda 3: visual analysis

- **Code:** `visual_analysis/lambda_function.py`. AWS function name `recipe_visual_analysis`,
  Python runtime, timeout should be 15 minutes.
- **Trigger:** S3 object created, prefix `analysis/`, suffix `.json`.
- **What it does:**
  1. Reads `analysis/<job>.json` and keeps the sentences with `needs_footage: true`.
  2. Loads the labelled reference photos from `reference/`, if any.
  3. Streams the video from S3 to the Gemini Files API once (resumable upload) and waits
     until it is `ACTIVE`.
  4. For each flagged sentence, asks Gemini about a window from 4 seconds before the sentence
     to 4 seconds after (`videoMetadata.startOffset` / `endOffset`, 2 frames per second, high
     media resolution). No ffmpeg: Gemini clips the video itself. Up to 3 clips run in
     parallel; each reply may take up to 5 minutes. A failed clip is tried once more.
  5. The request includes the whole transcript as context and asks for structured JSON
     (`responseJsonSchema`). Consistency, moisture and texture may only use fixed word lists.
  6. Deletes the uploaded video from Gemini (it would expire after 48 hours anyway).
  7. Saves `vdoanalysis/<job>.json`. A clip that fails gets an `error` field and the others
     are still saved. If every clip fails, the Lambda raises.
- **Environment:** `GEMINI_API_KEY`; optional `VIDEO_PREFIX` (default: bucket root),
  `GEMINI_MODEL`, `PAD_SECONDS` (default 4), `REFERENCE_PREFIX` (default `reference/`).
- **Role:** `recipe_visual_analysis-role-...` with inline policy `visual-s3-access`:
  `s3:GetObject` on `halwavideo/analysis/*` and `halwavideo/*.mp4` (and `reference/*` once
  photos are used), `s3:PutObject` on `halwavideo/vdoanalysis/*`.
- **History of test runs (console Test tab, S3 event for
  `analysis/halwa_video_4.mp4-6cf594d6.json`):**
  1. Looked for the video under `videos/`. Fixed: videos are at the bucket root.
  2. Gemini analysis succeeded, but saving failed: the policy still allowed `visual/*`. Fix
     given: change it to `vdoanalysis/*`.
  3. Every clip failed with "The read operation timed out" (the wait was 2 minutes). Fixed in
     code: 5-minute wait, parallel clips.
- **Status:** the latest code (reference photos, word lists, gesture-aware prompt) has not
  been confirmed in AWS. Next step is to deploy it, set the timeout to 15 minutes, confirm
  the policy uses `vdoanalysis/*`, and run the test again.

### Lambda 4: recipe agent

- **Code:** `recipe_agent/lambda_function.py`, built into a zip by `recipe_agent/build.py`.
  Function name `recipe_agent`. Python 3.12, x86_64.
- **Trigger:** S3 object created, prefix `vdoanalysis/`, suffix `.json`.
- **What it does:** a Strands agent with Gemini lines up the transcript and the visual details
  and writes the recipe. It may call `look_at_video` up to 6 times for 30 seconds each. Code
  then checks the result and flags doubtful amounts. Saves `recipes/<job>.json` and `.md`.
  Her usual amounts come from `recipe_agent/calibration.json`.
- **Environment:** `GEMINI_API_KEY`; optional `GEMINI_MODEL`.
- **Status:** code in the repo. Not confirmed in AWS. Every row in `calibration.json` is still
  a typical value, not measured. Full description: [RECIPE_AGENT.md](RECIPE_AGENT.md).

### Dashboard

- **Code:** `dashboard/index.html` and sample data in `dashboard/data/`.
- A static page that shows the pipeline, the timeline of flagged moments, the transcript and
  the recipe. Run it with `python -m http.server 8000` inside `dashboard/`.
- **Status:** works locally with the sample data. Not hosted. Only `results.json` and
  `analysis.json` are in the repo. See [DASHBOARD.md](DASHBOARD.md).

### Other files

- `ai.py`: small `ask(prompt)` helper for Gemini or Bedrock. Not used by any Lambda; each
  Lambda is self-contained so it can be pasted into the console.
- `play_video.py`: opens a private S3 video in the browser through a presigned URL.
- `res-1.json`, `res-2.json`, `res-3.json` and `halwa_video_4.mp4-6cf594d6.json`: sample
  outputs from test runs.
- `docs/FILMING_AND_MEASURING.md`: how to film, measure her amounts and photograph her
  kitchen.
- `docs/DEMO_SCRIPT_PROMPT.md`: prompt for writing the demo script. It was written before
  Lambda 4, so update it before use.
- `starter.md`: placeholder.

## Not built yet

1. A spoken recipe with Amazon Polly. Plan and the Hindi-text catch: [ROADMAP.md](ROADMAP.md#3-a-spoken-recipe-with-amazon-polly-not-built).
2. Hosting the dashboard (Amplify Hosting plus a small API Lambda): [ROADMAP.md](ROADMAP.md#4-hosting-the-dashboard-not-built).
3. Moving back to Bedrock once AWS lifts the restriction. For video, Bedrock would probably
   need clips cut with ffmpeg, because Gemini's clip offsets are Gemini-specific.
4. Measuring accuracy, and measuring the cook's own amounts for `calibration.json`.

## Working notes

- Never put API keys, AWS keys or the AWS account ID in code, chat or the repo.
- The Lambdas are edited locally and pasted into the AWS console. Changes in the repo do not
  reach AWS until someone pastes and clicks Deploy, or uploads the Lambda 4 zip.
- `lambda_function.py` exists four times (repo root, `start_transcription/`,
  `visual_analysis/` and `recipe_agent/`). Check which one you are editing. Lambda 4 carries
  its own copy of the `visual_analysis` code, so rebuild its zip after changing it.
- `recipe_agent/build/` and `recipe_agent/*.zip` are generated and ignored by git.
