# Architecture

How Recipe Lens works from the inside: the pipeline, the S3 bucket, how the pieces find
each other, and every file format. For setup steps see [DEPLOYMENT.md](DEPLOYMENT.md).

## The pipeline

```
 halwa_video_4.mp4  (bucket root)
        |  S3 event: object created, .mp4
        v
 Lambda 1  start_transcription ----------------> Amazon Transcribe job
                                                        |
                                                        v
                                         transcripts/<job>.json
                                                        |  S3 event
                                                        v
 Lambda 2  transcript analysis  ---- Gemini ---> results/<job>.json    (sentences)
                                            \--> analysis/<job>.json   (which need the video)
                                                        |  S3 event
                                                        v
 Lambda 3  visual analysis      ---- Gemini ---> vdoanalysis/<job>.json (what the clips show)
   reads the video and reference/                       |  S3 event
                                                        v
 Lambda 4  recipe agent         ---- Gemini ---> recipes/<job>.json
   reads the video again if needed                      recipes/<job>.md
```

There is no orchestrator. Each Lambda saves a file to S3, and S3 starts the next Lambda.
That makes every stage easy to test alone: put a file in the right folder and the stage runs.

### Naming

The Lambdas are numbered in pipeline order, 1 to 4. Older documents and the dashboard's
stage cards use the older numbering, where "Lambda 1" is the transcript analysis and
"Lambda 2" is the visual analysis. The code comments in `recipe_agent` and
`FILMING_AND_MEASURING.md` use the current numbering.

| Now | Folder | Suggested AWS function name | Older name |
|---|---|---|---|
| Lambda 1 | `start_transcription/` | `start_transcription` (not confirmed) | none |
| Lambda 2 | repo root `lambda_function.py` | `transcript_simplify` (inferred from its role name) | Lambda 1 |
| Lambda 3 | `visual_analysis/` | `recipe_visual_analysis` | Lambda 2 |
| Lambda 4 | `recipe_agent/` | `recipe_agent` | Lambda 4 |

## The S3 bucket

One bucket, `halwavideo`. The region is not recorded in the repo.

| Location | Written by | Read by | What it holds |
|---|---|---|---|
| `<name>.mp4` (bucket root) | you, by upload | Transcribe, Lambdas 3 and 4, `play_video.py` | the cooking video |
| `transcripts/<job>.json` | Amazon Transcribe | Lambda 2 | raw words with timings and confidence |
| `results/<job>.json` | Lambda 2 | the dashboard | clean sentences |
| `analysis/<job>.json` | Lambda 2 | Lambdas 3 and 4, the dashboard | sentences plus the decision and question for each |
| `vdoanalysis/<job>.json` | Lambda 3 | Lambda 4, the dashboard | what the vision model saw in each flagged clip |
| `recipes/<job>.json` and `.md` | Lambda 4 | the dashboard, people | the finished recipe |
| `reference/` | you, by upload | Lambdas 3 and 4 | optional labelled photos of the cook's kitchen, plus `labels.json` |

S3 folders appear when the first file is written, so you only create `reference/` yourself.

## How files find each other

The **job name** ties everything together. Lambda 1 builds it from the video's key:

```
halwa_video_4.mp4   ->   halwa_video_4.mp4-6cf594d6
                         ^ the key, with anything but letters, digits . _ - replaced by _
                                          ^ the first 8 characters of the Lambda request ID
```

Every later file is named after the job: `transcripts/<job>.json`, `results/<job>.json`,
and so on. Lambda 3 finds the video again by removing the `-xxxxxxxx` suffix
(`re.sub(r"-[0-9a-f]{8}$", "", job)`) and adding `VIDEO_PREFIX`.

**Consequence:** a video stored in a folder, such as `videos/dadi_halwa.mp4`, gets the job
name `videos_dadi_halwa.mp4-xxxxxxxx`, and Lambda 3 would look for `videos_dadi_halwa.mp4`,
which does not exist. Upload videos to the top level of the bucket. File names may use
letters, digits, `.`, `_` and `-` only, and must end in `.mp4`.

### Avoiding loops

Transcribe writes into the same bucket as the video, so every Lambda checks the key it
was started for and ignores anything that is not its own input:

| Lambda | Runs only for |
|---|---|
| 1 | a key that ends in `.mp4` and does not start with `transcripts/` |
| 2 | a key that starts with `transcripts/` and ends in `.json` |
| 3 | a key that starts with `analysis/` and ends in `.json` |
| 4 | a key that starts with `vdoanalysis/` and ends in `.json` |

Anything else logs `Skipping <key>` and returns. Set the S3 triggers to the same prefixes
and suffixes so the Lambdas are not started for nothing.

## The stages

### Lambda 1: start_transcription

- **Trigger:** object created, suffix `.mp4`.
- **Does:** starts one Transcribe job with `IdentifyLanguage=True`, the video as input
  and `transcripts/<job>.json` as output. It does not wait for the job.
- **Language:** identified automatically. The sample run came out as `hi-IN`.
- **Needs:** `transcribe:StartTranscriptionJob`, read access to the video, write access
  to `transcripts/*`.

### Lambda 2: transcript analysis

- **Trigger:** `transcripts/`, `.json`.
- **Step 1, sentences.** Joins Transcribe's items into sentences. A sentence ends at `।`,
  `.`, `?` or `!`. Each keeps its start time, end time, the lowest word confidence
  (`min_confidence`) and the words below 0.5 confidence (`low_confidence_words`).
  Saved to `results/<job>.json`.
- **Step 2, decisions.** Sends all sentences to the model in one request. The model must
  return one object per sentence: `needs_footage`, `reason`, `question` and 1 to 3
  `frame_times`. Code checks that no sentence was skipped. Saved to `analysis/<job>.json`.
- **What gets flagged:** food that visibly changes while cooking, a cooking step with no
  clear sign of when it is done, a vague amount ("थोड़ा सा", "चम्मच" with no size),
  something shown by hand ("इतना", "ऐसे"), and a number the recogniser was unsure of.
  Intros, sign-offs and clear steps are not flagged.
- **Model:** Gemini by default. `AI_PROVIDER=bedrock` switches to Bedrock's Converse API.
- **Retries:** up to 3 attempts on HTTP 429, 500 and 503, waiting 5 s, then 10 s.
- **Note:** `frame_times` is saved but not used yet. Lambda 3 cuts the clip from the
  sentence's own start and end.

### Lambda 3: visual analysis

- **Trigger:** `analysis/`, `.json`. **Timeout: 15 minutes.**
- **Reads:** the flagged sentences, the video, and `reference/` if it exists.
- **Does:**
  1. Streams the video from S3 to the Gemini Files API once (resumable upload) and waits
     up to 3 minutes until it is `ACTIVE`.
  2. For each flagged sentence, asks Gemini about the window from 4 seconds before the
     sentence to 4 seconds after (`startOffset` and `endOffset`, 2 frames per second, high
     media resolution). Gemini cuts the clip itself, so no ffmpeg is needed.
  3. Up to 3 clips run at the same time. Each reply may take up to 5 minutes.
  4. Each request carries the whole transcript for context and asks for structured JSON
     that follows a fixed schema.
  5. A clip that failed is tried once more. If it still fails, the section keeps an
     `error` text and the other clips are still saved. If every clip fails, the Lambda
     raises.
  6. Deletes the uploaded video from Gemini, which would also expire it after 48 hours.
- **Time guard:** a clip is only started if more than 6 minutes remain (reply timeout plus
  a minute to save). A short Lambda timeout therefore shows up as an error in the section.
- **Fixed word lists:** consistency, moisture and texture may only use the words in
  `visual_analysis/lambda_function.py`, so the same look always gets the same word and
  answers can be scored. If the model cannot see it, it says `not_visible`.
- **Reference photos:** at most 8, each under 400,000 bytes, `.jpg`, `.png` or `.webp`,
  listed in `reference/labels.json`. A missing folder is fine. A bad photo is skipped.
  See [FILMING_AND_MEASURING.md](FILMING_AND_MEASURING.md), part 3.

### Lambda 4: recipe agent

- **Trigger:** `vdoanalysis/`, `.json`. **Timeout: 15 minutes.**
- **Does:** an agent writes the recipe from the transcript and the visual details, checks
  it in code, and saves JSON and Markdown.
- **Full description:** [RECIPE_AGENT.md](RECIPE_AGENT.md).

## File formats

### `results/<job>.json`

```json
{
  "job": "halwa_video_4.mp4-b4a03b97",
  "language": "hi-IN",
  "text": "the full transcript as one string",
  "sentences": [
    {"id": 0, "start": 0.239, "end": 3.39, "text": "...", "min_confidence": 0.087,
     "low_confidence_words": ["क्विंटल"]}
  ]
}
```

### `analysis/<job>.json`

```json
{
  "job": "halwa_video_4.mp4-6cf594d6",
  "sentences": [
    {"id": 14, "start": 50.75, "end": 55.22, "text": "...", "low_confidence_words": [],
     "needs_footage": true,
     "reason": "Specific types and amounts of dry fruits are not specified in the speech",
     "question": "Which dry fruits are added to the halwa?",
     "frame_times": [52.5, 54.0]}
  ]
}
```

When `needs_footage` is false, `reason` and `question` are `null` and `frame_times` is `[]`.

### `vdoanalysis/<job>.json`

```json
{
  "job": "halwa_video_4.mp4-6cf594d6",
  "video": "halwa_video_4.mp4",
  "sections": [
    {"id": 14, "text": "...", "question": "...",
     "clip_start": 46.75, "clip_end": 59.22,
     "visual": { },
     "error": null}
  ]
}
```

Exactly one of `visual` and `error` is set. A `visual` object has these fields:

| Field | Meaning |
|---|---|
| `answer`, `confidence` | direct answer to the question, and `high`, `medium` or `low` |
| `cooking_stage` | for example roasting, simmering, garnishing |
| `ingredients[]` | `name`, `form`, `color`, `estimated_amount`, `amount_source` (`spoken`, `video`, `unknown`), `gesture`, `role` (`being_added`, `already_in_dish`, `garnish`, `visible_nearby`) |
| `food_appearance` | `color`, `texture[]`, `consistency`, `moisture`, `visible_fat`, `bubbling_or_steam` |
| `actions[]`, `action_timing` | what the cook does, and whether it happens `before_words`, `during_words`, `after_words` or `not_seen` |
| `cookware_and_tools[]`, `doneness_cues[]`, `on_screen_text[]` | as named |
| `description` | 3 to 5 sentences |
| `references_used[]` | labels of the reference photos it compared with |
| `uncertain[]` | what it could not identify for sure |

### `recipes/<job>.json`

| Part | Fields |
|---|---|
| Recipe | `title`, `ingredients[]`, `steps[]`, `tips[]` |
| Ingredient | `name`, `amount`, `amount_source` (`spoken`, `video`, `calibrated`, `calibrated_similar`, `suggested`), `needs_check`, `note`, `sentence_ids[]` |
| Step | `instruction`, `start_when`, `cooking_time`, `time_source` (`spoken`, `suggested`), `look_for`, `video_time`, `sentence_ids[]`, `her_words` |
| Tip | `text`, `sentence_ids[]` |

`sentence_ids` point back to the sentences in `analysis/<job>.json`, so every line of the
recipe can be traced to the words it came from. `her_words` is filled in by code from those
ids, never by the model.

`recipes/<job>.md` is the same recipe as readable Markdown.

## Models and where they are called

| Where | Call | Notes |
|---|---|---|
| Lambda 2 | Gemini `generateContent`, JSON reply | Plain HTTPS, standard library only. Bedrock Converse is the alternative. |
| Lambda 3 | Gemini Files API upload, then `generateContent` per clip | Structured output with `responseJsonSchema`. |
| Lambda 4 | Strands `Agent` with `GeminiModel` | Its `look_at_video` tool calls Lambda 3's own functions, which are copied into the zip as `visual_analysis.py`. |

The model name comes from `GEMINI_MODEL` and defaults to `gemini-3.8-flash`.

## Why it is built this way

- **Only a few seconds of video are analysed.** The transcript decides where to look.
  Sending a whole video costs more and takes longer, and most of it adds nothing.
- **S3 events, not a workflow engine.** Fewer parts to learn, and each stage can be
  re-run by copying a file. The cost is no central view of progress, which the dashboard
  partly fills.
- **No packages in Lambdas 1 to 3.** The code can be pasted into the console, which suits a
  team new to AWS. Lambda 4 needs the Strands SDK, so it is the only one with a build step.
- **Checks in code, not in the prompt.** Lambda 4 asks the model for evidence (`sentence_ids`)
  and then verifies it in code. The model cannot invent a tip or hide a doubtful number.
- **Gemini is replaceable.** Model calls sit in a few small functions. Lambda 2 already
  has the Bedrock switch. See [ROADMAP.md](ROADMAP.md) for what a move would take.

## Failure behaviour

| What fails | What happens |
|---|---|
| One clip in Lambda 3 | Retried once. Then recorded as `error`. The rest is saved. |
| Every clip in Lambda 3 | The Lambda raises, so there is no `vdoanalysis/` file and Lambda 4 does not start. |
| Gemini busy (429, 500, 503) | Retried up to 3 times with a growing wait. |
| Gemini cuts a reply short | The call raises with the `finishReason`. |
| A look in Lambda 4 fails | The tool returns the error text to the agent, which writes the recipe without it. |
| Lambda 4 runs short of time | The tool tells the agent to write the recipe with what it has. |
| No `reference/` folder | Everything runs without photos. The log says "No reference photos used". |
