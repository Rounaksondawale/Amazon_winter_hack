# System architecture: Andaaz Se

How the whole project fits together: six Lambdas, one S3 bucket and one web page. The second
half covers `recipe_web`, the Lambda that serves the page and connects it to the pipeline.

For every field in every file, see [ARCHITECTURE.md](ARCHITECTURE.md). That document was written
before Lambda 5 and `recipe_web` existed, so use this one for the overall picture.

## 1. The big picture

A person uploads a cooking video. About 10 to 12 minutes later (one run of a 1-minute video, on
20 December 2026) they can read the recipe and hear it in Hinglish.

```mermaid
flowchart TD
    B["Browser"] <-->|"page, progress, recipe"| W["recipe_web<br/>Lambda + Function URL"]
    B -->|"video, with a temporary link"| S[("S3 bucket<br/>halwavideo")]
    W <-->|"reads and lists files"| S

    S -->|".mp4"| L1["1. start_transcription"]
    L1 --> T["Amazon Transcribe"]
    T -->|"transcripts/"| L2["2. transcript analysis"]
    L2 -->|"analysis/"| L3["3. visual analysis"]
    L3 -->|"vdoanalysis/"| L4["4. recipe agent"]
    L4 -->|"recipes/"| L5["5. polly_audio"]
    L5 --> P["Amazon Polly"]
    P -->|"audio/"| S

    L2 & L3 & L4 & L5 <--> G{{"Google Gemini"}}
```

Two ideas explain most of the design:

1. **Files start the work.** Lambdas 1 to 5 never call each other. Each one saves a file to S3,
   and S3 starts the next one.
2. **The web page is separate from the pipeline.** `recipe_web` only hands out an upload link and
   reads files. If it is down, the pipeline still works, and the other way round.

## 2. The six Lambdas

All of them run in `us-east-1`.

| # | Code | Name in AWS | Started by | Writes | Timeout |
|---|---|---|---|---|---|
| 1 | [start_transcription/](../start_transcription/lambda_function.py) | `Andaza_se` | S3: `*.mp4` | a Transcribe job, which writes `transcripts/<job>.json` | 30 s |
| 2 | [lambda_function.py](../lambda_function.py) (repo root) | `transcript_simplify` | S3: `transcripts/*.json` | `results/<job>.json`, `analysis/<job>.json` | 5 min |
| 3 | [visual_analysis/](../visual_analysis/lambda_function.py) | `recipe_visual_analysis` | S3: `analysis/*.json` | `vdoanalysis/<job>.json` | 15 min |
| 4 | [recipe_agent/](../recipe_agent/lambda_function.py) | `recipe_agent` | S3: `vdoanalysis/*.json` | `recipes/<job>.json` and `.md` | 15 min |
| 5 | [polly_audio/](../polly_audio/lambda_function.py) | `recipe_audio` | S3: `recipes/*.json` | `audio/<job>/*.mp3` and `audio.json` | 5 min |
| 6 | [recipe_web/](../recipe_web/lambda_function.py) | `recipe_web` | a web request | nothing itself; it gives the browser a link to upload the video | 30 s |

The timeouts are the recommended settings. Lambda 2 took 64 seconds in a real run, so 1 minute
is not enough.

### What each one does

1. **start_transcription** starts an Amazon Transcribe job, with the language detected
   automatically, and does not wait for it.
2. **Transcript analysis** joins the words into sentences with times. Gemini then marks the
   sentences where words are not enough ("add dry fruits", "thoda sa") and writes a question
   about each one.
3. **Visual analysis** sends the video to Gemini and asks each question about its own part of the
   video, from 4 seconds before the sentence to 4 seconds after.
4. **Recipe agent** (Strands Agents SDK) combines words and video into a recipe. It may look at
   the video again. Code then checks the result and flags doubtful amounts.
5. **polly_audio** has Gemini rewrite each line in Hinglish, and Amazon Polly (voice: Kajal)
   speaks it: one mp3 for the ingredients and one per step. If the rewrite fails, it speaks
   English.
6. **recipe_web** serves the page and its API. See section 4.

## 3. How the files stay connected

Lambda 1 makes a **job name** from the video's name and 8 random characters. Every later file
carries it:

```
web-1766221200-3f9a1c2e.mp4                         the uploaded video
web-1766221200-3f9a1c2e.mp4-81c71a5b                the job name
recipes/web-1766221200-3f9a1c2e.mp4-81c71a5b.json   the recipe of that job
audio/web-1766221200-3f9a1c2e.mp4-81c71a5b/         the audio of that job
```

This is how `recipe_web` follows an upload: it knows the video's name, so it looks for files that
start with it.

Videos must be at the top level of the bucket, with no spaces in the name. `recipe_web` names
every upload itself, so visitors cannot get this wrong.

## 4. recipe_web in detail

### What it is

One Lambda with a **Function URL**, a public `https` address that runs the Lambda when someone
opens it. It does two jobs:

- **Web server:** sends the page, scripts and pictures, which are packed inside its zip.
- **API:** gives out upload links, reports progress and returns finished recipes.

Both are on the same address, so the page calls its API without any cross-origin setup.

### The routes

| Request | Who can use it | Returns |
|---|---|---|
| `GET /` and other files | everyone | the page and its files |
| `GET /api/example` | everyone | the example recipe and its audio links |
| `POST /api/upload` | everyone | a new video name and a temporary upload link |
| `GET /api/status?video=` | anyone who knows the video name | which stages are finished |
| `GET /api/result?job=` | anyone who knows the job name | the recipe, audio links and spoken text |

### What happens during an upload

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as recipe_web
    participant S as S3
    participant P as Lambdas 1 to 5

    B->>W: POST /api/upload (file size)
    W->>W: check the size
    W-->>B: video name and upload link (15 minutes)
    B->>S: send the video directly
    S->>P: start the pipeline
    loop every 10 seconds
        B->>W: GET /api/status?video=...
        W->>S: which files exist?
        W-->>B: finished stages
    end
    P->>S: audio/<job>/audio.json (written last)
    B->>W: GET /api/result?job=...
    W->>S: read the recipe and audio.json
    W-->>B: recipe, text and audio links (1 hour)
    B->>S: play the mp3 files
```

- **The video does not pass through the Lambda.** A Function URL accepts only about 6 MB per
  request, and our sample video is 7.2 MB. The browser sends it straight to S3.
- **The Lambda does not wait for the pipeline.** Each progress check is a short, separate request.
- **Progress comes from the files.** If `analysis/` has a file for this video, stage 2 is done.
  There is no database. `audio.json` is written after the last mp3, so it marks the end.

### How the page uses it

The page is in [dashboard/](../dashboard/). Two scripts talk to the API:

| Script | Section | Does |
|---|---|---|
| [result.js](../dashboard/result.js) | 03 Result | loads `/api/example`, shows the recipe, plays the audio and shows the spoken text |
| [upload.js](../dashboard/upload.js) | 04 Try it | uploads a video, shows the six progress steps, then shows the new recipe |

If the visitor reloads the page during a run, `upload.js` remembers the video and carries on.
After 25 minutes without a result, it says that a step has probably failed.

When the page runs locally without the API, `result.js` reads `dashboard/data/` instead.

### Settings

| Variable | Needed | Meaning |
|---|---|---|
| `EXAMPLE_JOB` | yes | the job shown to every visitor, such as `test_2.mp4-1a2b3c4d` |
| `BUCKET` | no | default `halwavideo` |
| `MAX_UPLOAD_MB` | no | default 50; `0` switches uploads off |

It does not need the Gemini key.

### Security

| Risk | Protection |
|---|---|
| Strangers using up the Gemini and Polly quota | the address is shared only with the judges; `MAX_UPLOAD_MB=0` stops uploads at once |
| Very large files | S3 itself refuses anything over the limit |
| Someone reading the bucket | the bucket stays private; links are temporary |
| Someone asking for other files | video and job names must match a fixed pattern, and only files in `web/` are served |
| Error messages giving away details | visitors see a general message; details go to CloudWatch |

Known limits: there is no login, so anyone who has the address can upload. A recipe can be opened by anyone who has its job name. Use demo videos only.

## 5. Deploying recipe_web

### Build the zip

```
python recipe_web/build.py
```

This needs no extra packages. It creates `recipe_web/recipe_web.zip` (about 1.7 MB):

```
recipe_web.zip
├── lambda_function.py
└── web/            a copy of dashboard/, without data/ and the demo pages
```

### Set it up once

1. **Lambda:** create `recipe_web`, Python 3.12, region `us-east-1`.
2. **Code:** Upload from, .zip file, choose `recipe_web.zip`.
3. **Configuration:** timeout 30 seconds, memory 512 MB, and the variables above.
4. **Role:** add this inline policy:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {"Effect": "Allow", "Action": "s3:PutObject", "Resource": "arn:aws:s3:::halwavideo/web-*.mp4"},
       {"Effect": "Allow", "Action": "s3:GetObject", "Resource": ["arn:aws:s3:::halwavideo/recipes/*", "arn:aws:s3:::halwavideo/audio/*"]},
       {"Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::halwavideo"}
     ]
   }
   ```

5. **Function URL:** Configuration, Function URL, Create, Auth type `NONE`.
6. **S3 CORS:** in the bucket's Permissions, allow the page to upload. Use the Function URL
   without a `/` at the end:

   ```json
   [
     {
       "AllowedHeaders": ["*"],
       "AllowedMethods": ["POST"],
       "AllowedOrigins": ["https://YOUR-URL.lambda-url.us-east-1.on.aws"],
       "ExposeHeaders": []
     }
   ]
   ```

### Update it later

Change the page or the code, run `build.py` again and upload the new zip. **The address stays the
same.** Deleting the Function URL or the Lambda loses the address for good.

### If something goes wrong

| What you see | Check |
|---|---|
| 403 Forbidden on the whole page | Auth type is `NONE`, and the public permission was added with the URL |
| The page loads without a recipe | `EXAMPLE_JOB` matches a file in `recipes/`, without `.json` |
| "Uploads are switched off" | `MAX_UPLOAD_MB` is not 0 |
| "The upload failed" | the CORS address matches the Function URL exactly |
| "S3 refused the video" | the role may write `web-*.mp4` |
| Progress stops at one step | the CloudWatch log of the Lambda for that step |

## 6. Why one Lambda for the page

| Option | Why not, for now |
|---|---|
| Amplify Hosting | good for websites, but still needs a backend Lambda, and our AWS account was still being verified |
| S3 with CloudFront | CloudFront is often blocked on accounts that are not verified yet |
| S3 website | plain `http`, public files, and still needs a backend |
| A server (EC2) | has to be run, secured and paid for all the time |

The page can move to Amplify later and keep `recipe_web` as its API. It would then need CORS on
the Function URL and the full API address in the two scripts.

## 7. Status on 20 December 2026

| Part | Status |
|---|---|
| Lambdas 1 to 5 | ran end to end in AWS from a single upload |
| `recipe_web` | live in AWS: shows the example recipe and takes uploads |
| Model | Gemini; Amazon Bedrock is planned once the account allows it |
| Accuracy of the recipes | not measured yet |
