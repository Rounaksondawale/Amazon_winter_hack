# Andaaz Se: recipe extraction from cooking videos

**[▶ Try the live demo](https://nzwuqqio4ix6tgpxe25qnppxpe0wuiwd.lambda-url.us-east-1.on.aws/)** · **[Watch the video (3 min)](https://youtu.be/eHZDue490gc)**

<a href="https://youtu.be/eHZDue490gc"><img src="./assets/card-video.svg" alt="Watch the Andaaz Se video on YouTube, 3 minutes" width="480"></a>




Cooking videos skip details. The cook says "add dry fruits" without naming them, or
"cook until it looks like this" without describing it. A transcript alone gives an
incomplete recipe.

Andaaz Se reads the transcript of a Hindi-English cooking video, finds the moments
where the words are not enough, and has a vision model watch only those few seconds
of video. A recipe agent then lines up what the cook says with what the cook does and
writes a recipe that someone cooking for the first time can follow.

Built for the Amazon Winter Hack.

## How it works

```
Cooking video uploaded to S3 (halwa_video_4.mp4)
  -> Lambda 1  start_transcription   starts an Amazon Transcribe job
  -> Amazon Transcribe               speech to timed words (Hindi-English)
  -> Lambda 2  transcript analysis   words to sentences; picks the moments that need the video
  -> Lambda 3  visual analysis       vision model watches those moments, 4 s before and after
  -> Lambda 4  recipe agent          words + video details -> finished recipe
  -> recipes/<job>.json and .md      ingredients, steps, how each step should look, tips
```

Each step starts by itself when the previous step saves its file to S3.

| Step | Code | Reads | Writes |
|---|---|---|---|
| Lambda 1: start transcription | [start_transcription/lambda_function.py](start_transcription/lambda_function.py) | the uploaded `.mp4` | starts a job that writes `transcripts/` |
| Amazon Transcribe | AWS service | the video | `transcripts/<job>.json` |
| Lambda 2: transcript analysis | [lambda_function.py](lambda_function.py) | `transcripts/` | `results/`, `analysis/` |
| Lambda 3: visual analysis | [visual_analysis/lambda_function.py](visual_analysis/lambda_function.py) | `analysis/`, the video, `reference/` | `vdoanalysis/` |
| Lambda 4: recipe agent | [recipe_agent/lambda_function.py](recipe_agent/lambda_function.py) | `vdoanalysis/`, `analysis/`, the video | `recipes/` |

The Lambdas are numbered in pipeline order. Older notes and the dashboard's stage
cards call the transcript analysis "Lambda 1" and the visual analysis "Lambda 2",
because the first Lambda did not exist yet when they were written.

### Lambda 2: which moments need the video?

Joins the words from Transcribe into sentences with start and end times, and notes
words the speech recogniser was unsure about (confidence below 0.5). A language model
then decides, for each sentence, whether the video must be checked. It flags a
sentence when the food visibly changes, when an amount is vague or shown by hand,
when there is no clear sign of when a step is done, or when a number was misheard.

Example from a gajar ka halwa video: of 17 sentences, 2 were flagged.

```json
{
  "id": 14,
  "text": "मिक्स करें और लास्ट में ड्राई फ्रूट डालकर गाजर के हलवे को सर्व करें।",
  "needs_footage": true,
  "reason": "Specific types and amounts of dry fruits added are not specified in the speech",
  "question": "Which dry fruits are added to the halwa?",
  "frame_times": [52.5, 54.0]
}
```

### Lambda 3: what does the video show?

Uploads the video to the vision model once, then asks about each flagged moment, from
4 seconds before the sentence to 4 seconds after. The model sees only that part of the
video, so no video editing is needed. For each moment it returns:

- the answer to the question, with a confidence level
- ingredients: name, form, colour, amount, and the hand gesture that showed the amount
- food appearance, described only with fixed word lists (consistency, moisture, texture)
- actions, cookware, signs the stage is done, on-screen text
- a short description, and anything it could not identify for sure

It can also compare the clip with labelled photos of the cook's own spoons and bowls.

### Lambda 4: the recipe agent

An agent (Strands Agents SDK, Gemini) gets the whole transcript, the visual details and
the long silent pauses. It writes the recipe, and may look at the video again with a
`look_at_video` tool when something is still unclear. Amounts come from, in order:
what the cook said, what the video showed, her measured amounts in
[recipe_agent/calibration.json](recipe_agent/calibration.json), and last a typical
amount marked "please check". Code then checks the result: unsupported tips are
dropped, doubtful amounts are flagged, and each step gets the cook's own words.

Details: [docs/RECIPE_AGENT.md](docs/RECIPE_AGENT.md).

## Dashboard

[dashboard/index.html](dashboard/index.html) is the web page: the team, the problem,
the solution, a finished recipe with audio, and a form to upload your own video. `recipe_web`
serves it in AWS. Run locally, it reads files from `dashboard/data/` and cannot upload.

```
cd dashboard
python -m http.server 8000      # then open http://localhost:8000
```

Details: [docs/DASHBOARD.md](docs/DASHBOARD.md).

## Technology

- **AWS:** S3, Amazon Transcribe, Lambda (Python), IAM
- **Model:** Google Gemini (`gemini-3.8-flash`) for the decisions, the vision analysis
  and the recipe agent
- **Agent framework:** Strands Agents SDK with the Gemini provider (Lambda 4 only)
- **Lambdas 1 to 3 have no extra packages.** They use only Python's standard library
  and boto3, so the code can be pasted straight into the Lambda console. Lambda 4 needs
  a zip built with [recipe_agent/build.py](recipe_agent/build.py).

**Why Gemini and not Amazon Bedrock?** We planned to use Bedrock, but every model
returned an error on our AWS account, including Amazon's own Nova in the console.
Gemini is a stand-in so the MVP can run. Lambda 2 has a setting to switch to Bedrock
(`AI_PROVIDER=bedrock`). Lambdas 3 and 4 are Gemini only. Moving to Bedrock is the next
step once the account issue is fixed. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Status

"In the repo" means the code is written and committed. "Confirmed in AWS" means someone
has run it there and checked the output. Update this table when you check.

| Part | In the repo | Confirmed in AWS |
|---|---|---|
| Lambda 1: start transcription | Yes | Working (full run on 2026-12-20) |
| Amazon Transcribe | n/a | Working (sample transcripts in the repo) |
| Lambda 2: transcript analysis | Yes | Working (full run on 2026-12-20) |
| Lambda 3: visual analysis | Yes, with reference photos and word lists | Working (full run on 2026-12-20), without reference photos |
| Lambda 4: recipe agent | Yes | Working (full run on 2026-12-20) |
| Lambda 5: spoken recipe (Amazon Polly) | Yes | Working (full run on 2026-12-20) |
| Web page and upload (`recipe_web`) | Yes | Working (2026-12-20) |
| Bedrock instead of Gemini | Not started | Blocked by the account issue |

## Known limitations

- Results have not been measured for accuracy yet. The filming and measuring checklist
  in [docs/FILMING_AND_MEASURING.md](docs/FILMING_AND_MEASURING.md) is the first step.
- The amounts in `calibration.json` are typical values, not yet measured in the cook's
  kitchen. The recipe shows them as suggestions with "please check".
- The sample outputs in the repo flag 2 of 17 sentences. The current Lambda 2 prompt
  also flags steps where the food visibly changes, so run the video again to see the
  difference.
- On Gemini's free tier, Google may use uploaded content to improve its products.
  Use demo videos only.
- Videos must be uploaded to the top level of the bucket. See
  [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#how-files-find-each-other).
- The Lambdas are pasted into the AWS console by hand. There is no deployment script and
  no automated tests.

## Repository layout

| Path | What it is |
|---|---|
| `start_transcription/` | Lambda 1 |
| `lambda_function.py` | Lambda 2 (the repo root, so be careful which file you edit) |
| `visual_analysis/` | Lambda 3 |
| `recipe_agent/` | Lambda 4, its `build.py`, `requirements.txt` and `calibration.json`. The `build/` folder and the `.zip` are generated and not committed. |
| `dashboard/` | The static demo page, its sample data, and `pixel-snow.js` and `pixel-terrain.js`, reusable pixel-art snow and snow-hill components (the hills carry small animated props, and the snow has a demo page) |
| `ai.py` | Small `ask(prompt)` helper for Gemini or Bedrock. No Lambda uses it. |
| `play_video.py` | Opens a private S3 video in the browser through a presigned URL |
| `res-1.json`, `res-2.json`, `res-3.json`, `halwa_video_4.mp4-6cf594d6.json` | Sample outputs saved from test runs of `halwa_video_4` |
| `docs/` | Project documentation, listed below |
| `MVP.md` | The original MVP overview, kept for history |
| `starter.md` | Placeholder |

## Documentation

| File | Read it to |
|---|---|
| [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | Get up to speed before working on the project: decisions, history, open problems |
| [docs/SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md) | See the whole system: all six Lambdas, the web page and how `recipe_web` is deployed |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Understand the pipeline, the S3 layout and every file format |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Set up or update the AWS side, and fix common errors |
| [docs/RECIPE_AGENT.md](docs/RECIPE_AGENT.md) | See how Lambda 4 builds and checks the recipe |
| [docs/DASHBOARD.md](docs/DASHBOARD.md) | Run or change the demo page |
| [docs/FILMING_AND_MEASURING.md](docs/FILMING_AND_MEASURING.md) | Film a video and measure the cook's usual amounts |
| [docs/ROADMAP.md](docs/ROADMAP.md) | See what is next: Bedrock, spoken recipes, hosting |
| [docs/DEMO_SCRIPT_PROMPT.md](docs/DEMO_SCRIPT_PROMPT.md) | Prompt for writing the demo script |

Keep API keys in the Lambda environment variables, never in the code or the repo.
