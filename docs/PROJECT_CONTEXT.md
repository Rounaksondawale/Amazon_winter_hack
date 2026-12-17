# Project context: recipe extraction from cooking videos

Read this before working on the project. It records what has been built, how it is
deployed and what is still open, as of 2026-12-18. Facts marked "unconfirmed" have
not been checked in AWS.

## Goal

Turn a cooking video (Hindi mixed with English) into a complete written recipe.
Speech gives most of the steps, but some details are only visible on screen: which
dry fruits were added, how much, what colour and texture the food has at each stage.
The pipeline finds those moments and asks a vision model to look at only those
parts of the video, because analysing a whole video is slow and costs more.

## Constraints and decisions

- **Hackathon:** Amazon winter hackathon. The team wants Amazon Bedrock as the
  model provider in the final version.
- **Bedrock is blocked.** Every Bedrock model returns HTTP 400, including Amazon
  Nova Lite in the console playground. That points to an account-level problem
  (likely an AWS restriction on the account), not the code or IAM. The exact error
  text was never captured. The Bedrock "model access" page is retired: models are
  enabled on first use. Unresolved.
- **Google Gemini is the temporary model for the MVP**, decided by the team. Model:
  `gemini-3.8-flash`, called over plain HTTPS with Python's standard library, so the
  Lambdas need no extra packages. The key is in the `GEMINI_API_KEY` environment
  variable. Free-tier content can be used by Google to improve its products, so use
  demo videos only.
- **Lambda 1 keeps a switch back to Bedrock** (`AI_PROVIDER=bedrock`). Lambda 2 is
  Gemini only.
- **The team is new to AWS.** Give console steps one screen at a time.

## Pipeline

All data is in one S3 bucket, `halwavideo`. Region: unconfirmed.

```
halwa_video_4.mp4                (bucket root)
   | Amazon Transcribe, language hi-IN (how the job is started is not in this repo)
   v
transcripts/<job>.json           Transcribe output
   | S3 trigger -> Lambda 1
   v
results/<job>.json               clean sentences with timings
analysis/<job>.json              which sentences need the video
   | S3 trigger (prefix analysis/, suffix .json) -> Lambda 2
   v
vdoanalysis/<job>.json           visual details per flagged sentence
```

The job name is the video file name plus a suffix, for example
`halwa_video_4.mp4-6cf594d6`. Lambda 2 removes the `-xxxxxxxx` suffix to find the
video.

## Components

### Lambda 1: transcript analysis

- **Code:** `lambda_function.py` (repo root). AWS function name probably
  `transcript_simplify` (inferred from its role name; unconfirmed).
- **Trigger:** S3 object created under `transcripts/` (the code skips other keys).
- **What it does:**
  1. Joins Transcribe's word list into sentences, splitting on `।` `.` `?` `!`.
     Each sentence keeps start and end time, lowest word confidence and the words
     with confidence below 0.5.
  2. Saves them to `results/<job>.json`.
  3. Sends all sentences in one request. The model returns, per sentence,
     `needs_footage`, `reason`, `question` and 1 to 3 `frame_times`.
  4. Saves the decisions to `analysis/<job>.json`.
- **Environment:** `GEMINI_API_KEY`; optional `AI_PROVIDER` (`gemini` default or
  `bedrock`), `GEMINI_MODEL`, `MODEL_ID` (Bedrock, default
  `us.anthropic.claude-haiku-5-5`).
- **Role:** `transcript_simplify-role-...` with `bedrock_analysis_access`,
  `HalwavideoTranscriptPolicy` and a generated Lambda logging policy.
- **Status:** working with Gemini. On `halwa_video_4` it flagged 2 of 17 sentences:
  the halwa's appearance (sentence 9) and which dry fruits were added (sentence 14).
- **Known gap:** it does not flag steps where the food visibly changes (roasting,
  reducing) when the words are clear, so their colour and texture are not captured.
  Suggested fix, not applied: add to `SYSTEM` "Also set needs_footage to true for
  every step where the food visibly changes (roasting, simmering, reducing,
  thickening), even if the words are clear, and ask what colour, texture and
  consistency it has."

### Lambda 2: visual analysis

- **Code:** `visual_analysis/lambda_function.py`. AWS function name
  `recipe_visual_analysis`, Python runtime, timeout should be 15 minutes.
- **Trigger:** S3 object created, prefix `analysis/`, suffix `.json`.
- **What it does:**
  1. Reads `analysis/<job>.json` and keeps the sentences with `needs_footage: true`.
  2. Streams the video from S3 to the Gemini Files API once (resumable upload) and
     waits until it is `ACTIVE`.
  3. For each flagged sentence, asks Gemini about a window from 4 seconds before
     the sentence to 4 seconds after (`videoMetadata.startOffset` / `endOffset`, 2
     frames per second, high media resolution). No ffmpeg: Gemini clips the video
     itself. Up to 3 clips run in parallel; each reply may take up to 5 minutes.
  4. The request includes the whole transcript as context and asks for structured
     JSON (`responseJsonSchema`): the answer, confidence, cooking stage,
     ingredients (name, form, colour, estimated amount, role), food appearance
     (colour, texture, consistency, moisture, visible fat, bubbling or steam),
     actions, cookware, doneness cues, on-screen text, a description and
     uncertain items.
  5. Deletes the uploaded video from Gemini (it would expire after 48 hours anyway).
  6. Saves `vdoanalysis/<job>.json`. A clip that fails gets an `error` field and the
     others are still saved. If every clip fails, the Lambda raises.
- **Environment:** `GEMINI_API_KEY`; optional `VIDEO_PREFIX` (default: bucket root),
  `GEMINI_MODEL`, `PAD_SECONDS` (default 4).
- **Role:** `recipe_visual_analysis-role-...` with inline policy
  `visual-s3-access`: `s3:GetObject` on `halwavideo/analysis/*` and
  `halwavideo/*.mp4`, `s3:PutObject` on `halwavideo/vdoanalysis/*`.
- **History of test runs (console Test tab, S3 event for
  `analysis/halwa_video_4.mp4-6cf594d6.json`):**
  1. Looked for the video under `videos/`. Fixed: videos are at the bucket root.
  2. Gemini analysis succeeded, but saving failed: the policy still allowed
     `visual/*`. Fix given: change it to `vdoanalysis/*`.
  3. Every clip failed with "The read operation timed out" (the wait was 2
     minutes). Fixed in code: 5-minute wait, parallel clips.
- **Status:** the latest code has not yet been confirmed working in AWS. Next step
  is to deploy it, set the timeout to 15 minutes, confirm the policy uses
  `vdoanalysis/*`, and run the test again.

### Other files

- `ai.py`: small `ask(prompt)` helper for Gemini or Bedrock. Not used by either
  Lambda; each Lambda is self-contained so it can be pasted into the console.
- `play_video.py`: opens a private S3 video in the browser through a presigned URL.
- `starter.md`: placeholder.

## Not built yet

1. Combine the transcript and the visual details into the final recipe
   (ingredients with amounts, numbered steps, visual cues for each stage).
2. A way to show the result (web page or app) for the demo.
3. Moving back to Bedrock once AWS lifts the restriction. For video, Bedrock would
   probably need clips cut with ffmpeg, because Gemini's clip offsets are
   Gemini-specific.

## Working notes

- Never put API keys, AWS keys or the AWS account ID in code, chat or the repo.
- The Lambdas are edited locally and pasted into the AWS console; there is no
  deployment script. Changes in the repo do not reach AWS until someone pastes and
  clicks Deploy.
- `lambda_function.py` exists twice (repo root and `visual_analysis/`). Check which
  one you are editing.
