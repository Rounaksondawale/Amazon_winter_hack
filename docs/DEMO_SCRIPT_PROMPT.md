# Task: write the demo script for our hackathon project

You are writing the script our team will read aloud while demoing the project to
hackathon judges. First read `docs/PROJECT_CONTEXT.md` and the code it points to:
`lambda_function.py` and `visual_analysis/lambda_function.py`. Use only facts from
those files. Where something is not built or not confirmed, do not present it as
working.

## The audience

Judges at an Amazon hackathon. They know AWS in general but have not seen our
project. They are short on time and judge on the problem, how well it works,
technical choices and what comes next.

## What the script must cover

1. **The problem**, in two or three sentences: Indian cooking videos are full of
   "add this much" and "cook until it looks like this", so a transcript alone gives
   an incomplete recipe.
2. **The pipeline at a glance:** video, then transcript, then deciding which
   moments need the video, then looking at only those moments, then the result.
   Suggest a simple diagram for a slide.
3. **Each component, one by one,** in pipeline order. For each, say what it does,
   why it exists and what the judges see on screen:
   - S3 bucket and its folders
   - Amazon Transcribe (Hindi-English speech to timed words)
   - Lambda 1: sentences, confidence and the decision which moments need footage
   - Lambda 2: Gemini watching only the flagged clips, with 4 seconds of padding
   - The JSON output in `vdoanalysis/`
4. **A live example** using `halwa_video_4` (gajar ka halwa): 17 sentences, only 2
   needed the video, for example sentence 14 where the speaker says "add dry
   fruits" without naming them. Leave placeholders such as
   `[INSERT: dry fruits Gemini identified]` for results we have not seen yet.
   Never invent model output.
5. **Why it is efficient:** the model looks at a few seconds of video instead of the
   whole video.
6. **Honest status and next steps:** Gemini is a temporary stand-in because Bedrock
   returned errors on our account. The plan is to move to Bedrock. Building the
   final recipe from transcript plus visual details is still to do.
7. **A one-line close.**

## Format

- Spoken length: about 3 minutes, roughly 400 to 450 words of speech.
- Split it into sections with a time budget each, for example "0:00-0:20 Problem".
- For each section give two parts: **Say** (the words to speak) and **Show** (what
  is on screen: a slide, the S3 console, a JSON file).
- Plain, confident spoken English. Short sentences. No marketing words such as
  "revolutionary" or "seamless".
- Explain technical terms the first time, for example what a Lambda trigger is.
- After the script, add:
  - A **demo checklist**: what to open in which browser tab before starting.
  - A **backup plan** if the live run fails, for example showing a saved output
    file.
  - **Likely judge questions** with short answers, including "Why not Bedrock?",
    "What does it cost per video?" and "How accurate is it?". If the files do not
    give the answer, say what the team should measure instead of making one up.

## Do not

- Do not include API keys, AWS account IDs or other secrets.
- Do not claim results, accuracy figures or costs that are not in the files.
