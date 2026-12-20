# Data flow, end to end

How one cooking video becomes a written and spoken recipe. Every step saves a file to the S3
bucket `halwavideo`, and that new file starts the next step. There is no orchestrator.
For file formats and design choices see [ARCHITECTURE.md](ARCHITECTURE.md).

```mermaid
flowchart TD
    V["Cooking video<br/>halwa_video_4.mp4"] -->|"upload, .mp4 event"| L1["Lambda 1<br/>start_transcription"]
    L1 -->|"starts a job"| T["Amazon Transcribe"]
    T --> F1[("transcripts/job.json<br/>timed words")]

    F1 -->|"S3 event"| L2["Lambda 2<br/>transcript analysis"]
    L2 <-->|"which sentences need the video?"| G2{{"Gemini or Bedrock"}}
    L2 --> F2a[("results/job.json<br/>sentences")]
    L2 --> F2b[("analysis/job.json<br/>flags and questions")]

    F2b -->|"S3 event"| L3["Lambda 3<br/>visual analysis"]
    V -.->|"clips around flagged sentences"| L3
    R[("reference/<br/>kitchen photos, optional")] -.-> L3
    L3 <-->|"what is in each clip?"| G3{{"Gemini"}}
    L3 --> F3[("vdoanalysis/job.json<br/>what the video shows")]

    F3 -->|"S3 event"| L4["Lambda 4<br/>recipe agent"]
    F2b -.->|"transcript"| L4
    V -.->|"looks again if needed"| L4
    R -.-> L4
    L4 <-->|"write the recipe"| G4{{"Gemini"}}
    L4 --> F4[("recipes/job.json and .md<br/>finished recipe")]

    F4 -->|"S3 event, .json"| L5["Lambda 5<br/>polly_audio"]
    L5 <-->|"rewrite in Hinglish"| G5{{"Gemini"}}
    L5 <-->|"text to mp3"| P["Amazon Polly"]
    L5 --> F5[("audio/job/<br/>ingredients.mp3, step-N.mp3, audio.json")]

    F4 --> D["Web page<br/>recipe_web"]
    F5 --> D
```

## Step by step

`<job>` is the video's name plus 8 characters, such as `halwa_video_4.mp4-6cf594d6`. Lambda 1
creates it, and every later file carries it, so the files of one video stay together.

| Step | Starts when | Reads | Does | Writes |
|---|---|---|---|---|
| Lambda 1 | an `.mp4` is uploaded to the top level of the bucket | the video | starts a Transcribe job | (Transcribe writes `transcripts/<job>.json`) |
| Lambda 2 | a `transcripts/` file appears | the timed words | builds sentences, then picks those that need the video | `results/<job>.json`, `analysis/<job>.json` |
| Lambda 3 | an `analysis/` file appears | flagged sentences, the video, `reference/` | looks at each flagged moment, 4 s before and after | `vdoanalysis/<job>.json` |
| Lambda 4 | a `vdoanalysis/` file appears | `vdoanalysis/`, `analysis/`, the video, `reference/` | writes the recipe and checks it in code | `recipes/<job>.json`, `.md` |
| Lambda 5 | a `recipes/` `.json` file appears | the recipe | rewrites each line in Hinglish and speaks it | `audio/<job>/` |

## The web page

`recipe_web` (a Lambda with a Function URL) serves the page, gives the browser a temporary link to
upload a video, and reads `recipes/` and `audio/` to show the result. See
[SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md).
