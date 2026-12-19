# Recipe extraction from cooking videos (MVP)

> **Historical snapshot.** This is the original MVP overview, from when the pipeline had
> two Lambdas. The pipeline now has four, plus a dashboard. For the current state see
> [README.md](README.md) and [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md).

Cooking videos skip details. The cook says "add dry fruits" without naming them, or
"cook until it looks like this" without describing it. A transcript alone gives an
incomplete recipe.

This MVP reads the transcript of a Hindi-English cooking video, finds the moments
where the words are not enough, and has a vision model watch only those few
seconds of video. The result is a JSON file with the missing details: which
ingredients, roughly how much, and what the food looks like.

## How it works

```
Cooking video (S3)
  -> Amazon Transcribe         speech to timed words (Hindi-English)
  -> Lambda 1                  words to sentences; picks the moments that need the video
  -> Lambda 2                  vision model watches those moments, 4 s before and after
  -> JSON with visual details  ingredients, amounts, colour, texture, doneness
```

Each step starts by itself when the previous step saves its file to S3.

| Step | Code | Reads | Writes |
|---|---|---|---|
| Transcribe | AWS service | `<video>.mp4` | `transcripts/<job>.json` |
| Lambda 1: transcript analysis | [lambda_function.py](lambda_function.py) | `transcripts/` | `results/`, `analysis/` |
| Lambda 2: visual analysis | [visual_analysis/lambda_function.py](visual_analysis/lambda_function.py) | `analysis/` and the video | `vdoanalysis/` |

### Lambda 1: which moments need the video?

Joins the words from Transcribe into sentences with start and end times, and notes
words the speech recogniser was unsure about. A language model then decides, for
each sentence, whether the video must be checked. It answers with a question and
the times to look at.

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

### Lambda 2: what does the video show?

Uploads the video to the vision model once, then asks about each flagged moment,
from 4 seconds before the sentence to 4 seconds after. The model sees only that
part of the video, so no video editing is needed. For each moment it returns:

- the answer to the question, with a confidence level
- ingredients: name, form (slivered, grated, powdered), colour, estimated amount
- food appearance: colour, texture, consistency, moisture, visible ghee, steam
- actions, cookware, signs the stage is done, on-screen text
- a short description, and anything it could not identify for sure

## Technology

- **AWS:** S3, Amazon Transcribe, Lambda (Python)
- **Model:** Google Gemini (`gemini-3.8-flash`) for both decisions and vision
- **No extra packages:** the Lambdas use only Python's standard library and boto3,
  so the code can be pasted straight into the Lambda console

**Why Gemini and not Amazon Bedrock?** We planned to use Bedrock, but every model
returned an error on our AWS account, including Amazon's own Nova in the console.
Gemini is a stand-in so the MVP can run. Lambda 1 already has a setting to switch
to Bedrock (`AI_PROVIDER=bedrock`), and moving to Bedrock is the next step once
the account issue is fixed.

## Status

| Part | Status |
|---|---|
| Transcribe | Working |
| Lambda 1: transcript analysis | Working |
| Lambda 2: visual analysis | Built and tested locally; running in AWS is being finalised |
| Final written recipe | Not built yet |
| Demo front end | Not built yet |
| Bedrock instead of Gemini | Blocked by the account issue |

## Known limitations

- Lambda 1 flags only missing details, so it does not yet capture how the food
  looks at stages that the cook describes clearly in words, such as roasting.
- On Gemini's free tier, Google may use uploaded content to improve its products.
  Use demo videos only.
- Results have not yet been measured for accuracy.

## Setup

1. **S3:** one bucket. Videos at the top level, plus the folders `transcripts/`,
   `results/`, `analysis/` and `vdoanalysis/`.
2. **Lambda 1:** Python runtime, code from [lambda_function.py](lambda_function.py).
   - Trigger: S3 object created, prefix `transcripts/`
   - Environment: `GEMINI_API_KEY`
   - Timeout: 1 minute or more
   - Permissions: read `transcripts/`, write `results/` and `analysis/`
3. **Lambda 2:** Python runtime, code from
   [visual_analysis/lambda_function.py](visual_analysis/lambda_function.py).
   - Trigger: S3 object created, prefix `analysis/`, suffix `.json`
   - Environment: `GEMINI_API_KEY`
   - Timeout: 15 minutes
   - Permissions: read `analysis/*` and `*.mp4`, write `vdoanalysis/*`

Keep API keys in the Lambda environment variables, never in the code.

## Next steps

1. Confirm Lambda 2 in AWS and review the quality of its answers.
2. Flag steps where the food visibly changes, to capture colour and texture.
3. Combine the transcript and visual details into a finished recipe.
4. Build a simple page to show the recipe for the demo.
5. Move to Amazon Bedrock.

More detail: [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md).
