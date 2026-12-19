# Roadmap

What is next. **Nothing on this page is built yet** unless it says so. Items are in the
order we suggest doing them. For what exists today, see the status table in the
[README](../README.md#status).

## 1. Confirm what is already written

Most of the pipeline is code that has not been checked in AWS.

- Deploy Lambda 1 and check that an upload starts a Transcribe job.
- Deploy the latest Lambda 3 and the Lambda 4 zip, run `halwa_video_4` end to end, and update
  the status table.
- Re-run Lambda 2 with its current prompt. The sample files flag 2 of 17 sentences, and the
  prompt now also flags steps where the food visibly changes.
- Measure accuracy. [FILMING_AND_MEASURING.md](FILMING_AND_MEASURING.md) is the start. The
  fixed word lists for appearance exist so that answers can be scored.

## 2. Amazon Bedrock

**Status: blocked.** Every Bedrock model returns HTTP 400 on our account, including Amazon
Nova Lite in the console. That points to an account level cause, not the code or IAM, but
the exact error text was never captured.

Next step: run one call from the AWS CLI and keep the full error. Save this as `hello.json`:

```json
[{"role": "user", "content": [{"text": "Say hello"}]}]
```

then run:

```
aws bedrock-runtime converse --model-id <a Nova model ID> --messages file://hello.json --region <region>
```

Things to check from the error: whether it names a missing payment method, account
verification, a region that does not offer the model, or a restriction that only AWS Support
can lift. Trying another region is cheap.

If Bedrock starts working:

- Lambda 2 only needs `AI_PROVIDER=bedrock` (set `MODEL_ID`).
- Lambdas 3 and 4 are Gemini only. Gemini cuts clips itself with `startOffset` and
  `endOffset`, and Bedrock cannot, so the video would have to be cut into clips first, for
  example with ffmpeg in a Lambda layer, and each clip sent as the model's input.
- Lambda 4 would need a Bedrock model provider in place of `GeminiModel`.

## 3. A spoken recipe with Amazon Polly (not built)

Read each step aloud while someone cooks, in Hindi.

**Design:**

```
recipes/<job>.json -> new Lambda (Polly) -> audio/<job>/step-1.mp3, step-2.mp3, ...
```

- Trigger: object created, prefix `recipes/`, suffix `.json`. The audio goes under `audio/`,
  not `recipes/`, so the Lambda cannot start itself.
- Role: `polly:SynthesizeSpeech`, `s3:GetObject` on `recipes/*`, `s3:PutObject` on `audio/*`.
- One file per step, so the dashboard can play each step on its own.
- Voice: Kajal, neural engine. She is a bilingual Hindi and Indian English voice.
- Only boto3 is needed, so it can be pasted into the console like Lambdas 1 to 3.

**The catch is the script the text is written in.** The recipe is English with Hindi names in
Latin letters, such as "elaichi". Polly reads Latin letters as English, so Hindi words would
sound wrong. Devanagari is read as Hindi, and English words in Latin letters inside a Hindi
sentence are read as English. So the Lambda should first ask Gemini to rewrite each step in
Hinglish, with Hindi words in Devanagari and English words left alone, for example:

> `Hot ghee में गाजर डालें और तब तक भूनें जब तक रंग गहरा न हो जाए।`

and then synthesise that with `LanguageCode="hi-IN"`.

**Verify before building.** None of this has been tried on our account. Paste these three
lines into the Polly console (Language Hindi, Voice Kajal, Engine Neural) and listen:

1. `गाजर को गरम घी में डालें और पांच मिनट भूनें।` should sound like Hindi.
2. `Hot ghee में गाजर डालें और 5 minute भूनें।` should switch between Hindi and English.
3. `gajar ko ghee mein daalein aur paanch minute bhoonein.` should sound like badly read
   English, which is why the rewrite step is needed.

If Kajal is missing in the region, try another region. A fallback is Aditi, which is a
standard-engine voice. Check the current pricing page for the free tier and the cost per
character, a recipe is only a few thousand characters.

## 4. Hosting the dashboard (not built)

**Recommended:** AWS Amplify Hosting. It is the easiest option for a team new to AWS: zip the
`dashboard/` folder and drag it into the console ("deploy without Git"), and you get an HTTPS
link in about a minute. S3 static website hosting serves plain HTTP and invites making a
bucket public, and the video bucket must stay private.

The page cannot read the private bucket directly, and the browser must never hold AWS
credentials. So the data goes through a small API:

```
Amplify Hosting (dashboard)  ->  API Lambda (Function URL, CORS on)  ->  S3 (private)
                                          returns the JSON files and short-lived links to audio
```

Steps:

1. **API Lambda** with a Function URL. It returns `results`, `analysis`, `vdoanalysis`,
   `recipe` for a job, plus presigned links to the audio. CORS allows only the Amplify domain.
   An API Gateway would also work, with more screens to click through.
2. **Dashboard changes.** Replace `DATA_DIR` with the API URL and change `load()` to ask for
   one file name, add a play button to each recipe step, add a Polly stage card, and update
   the footer.
3. **Deploy** the zip to Amplify, then add its URL to the Function URL's CORS setting.

**Demo fallback.** Before the demo, copy the final JSON files and the mp3s into
`dashboard/data/` and deploy that zip. The site then works without the backend, so a timeout
or an AWS problem cannot break the demo. Keep the API version as the live path.

A Function URL with no login can be opened by anyone who has the link. That is acceptable for
demo videos only.

## 5. Smaller improvements

| Idea | Why |
|---|---|
| Move `GEMINI_API_KEY` to AWS Secrets Manager | Keys stop sitting in environment variables. |
| Use `frame_times` or drop it | Lambda 2 asks for them, but Lambda 3 ignores them. |
| Restrict Transcribe's language options | Lambda 1 identifies any language. A short list (Hindi, English) is less likely to guess wrong. |
| A deployment script | Today every change is pasted into the console by hand. |
| Tests for the pure functions | `build_sentences`, `check_recipe` and `to_markdown` need no AWS. |
| Step Functions in place of the S3 chain | Retries and a view of progress, at the cost of rewiring code that works. |
| Amazon Translate for other languages | The recipe is only in English. |
| Transcribe custom vocabulary | Fewer misheard Hindi cooking words. |
| An SNS or EventBridge notice when a recipe is ready | Nice to have. |
| Measure a second cook | `calibration.json` is for one kitchen. A different cook needs a new file. |
