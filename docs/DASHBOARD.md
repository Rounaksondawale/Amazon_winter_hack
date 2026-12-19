# Dashboard

[dashboard/index.html](../dashboard/index.html) is the demo page, named "Recipe Lens". It is
one HTML file with no build step and no libraries. It shows what each stage of the pipeline
produced, next to the video.

## Run it

```
cd dashboard
python -m http.server 8000
```

Open <http://localhost:8000>. A local web server is needed, because browsers do not let a page
opened from disk read the `data/` files.

If the data files are missing, the page shows "Could not load data/*.json".

## What it shows

| Section | Shows | Data it needs |
|---|---|---|
| Header facts | Number of sentences, how many need the video, seconds of video watched and the share of the whole, number of unsure words | `results.json`, `analysis.json` |
| 01 Pipeline | Four stage cards (Transcribe, the transcript analysis, the visual analysis, the recipe agent), each marked DONE or WAITING depending on whether its file loaded | all four files |
| 02 Moments | The video, a timeline, the filterable transcript and a detail panel | `results.json`, `analysis.json`, `vdoanalysis.json` |
| 03 Final recipe | Ingredients with the source of each amount, steps, tips | `recipe.json` |

### The timeline

- Blue blocks are sentences that need the video.
- Striped areas are the 4 seconds before and after each, which is the part the vision model
  sees. Overlapping windows are merged, so the "video watched" number counts each second once.
- Sentences with words the speech recogniser was unsure of are marked.
- Click a block to select the sentence, jump the video to it, and show its details. Click
  elsewhere on the bar to seek.

### The detail panel

For the selected sentence: the sentence, why it was flagged, the clip window, the speech
confidence, the unsure words, and the question for the vision model. When `vdoanalysis.json`
has the answer, it also shows the confidence, the answer, the ingredients seen, colour,
texture, consistency, "done when" cues, and what could not be identified. A clip that failed
shows its error.

### The recipe

Each ingredient shows a tag for where its amount came from (`spoken`, `video`, `calibrated`,
`calibrated_similar`, `suggested`) and a "check" flag for doubtful amounts. Each step shows its
time and look-for text, and a button that jumps the video to that moment. Tips are listed
below.

### The video

The video is not in the dashboard's data, because the bucket is private. Load it by one of:

- **Load video** in the top bar, to pick `halwa_video_4.mp4` from your computer
- pasting a link into the box under the player, such as the one `play_video.py` prints
- opening the page with `?video=<URL>`

## Data files

Put these in `dashboard/data/`. All are JSON files produced by the pipeline, copied under a
fixed name.

| File | Copy it from | In the repo |
|---|---|---|
| `results.json` | `results/<job>.json` | yes (sample) |
| `analysis.json` | `analysis/<job>.json` | yes (sample) |
| `vdoanalysis.json` | `vdoanalysis/<job>.json` | no |
| `recipe.json` | `recipes/<job>.json` | no |

With the AWS CLI:

```
aws s3 cp s3://halwavideo/results/<job>.json     dashboard/data/results.json
aws s3 cp s3://halwavideo/analysis/<job>.json    dashboard/data/analysis.json
aws s3 cp s3://halwavideo/vdoanalysis/<job>.json dashboard/data/vdoanalysis.json
aws s3 cp s3://halwavideo/recipes/<job>.json     dashboard/data/recipe.json
```

Or download the files in the S3 console and rename them.

A missing file is not an error: that stage stays WAITING and its section explains what to
save. This means the page works with only the first two files.

**About the sample data.** `results.json` and `analysis.json` come from two different
Transcribe runs of the same video (the job names end in `b4a03b97` and `6cf594d6`). All 17
sentences have identical text and ids, so they line up. If you add files from a new video,
copy all of them from the same job, because the page joins them by sentence id.

## How it works

- `DATA_DIR = 'data/'` at the top of the script is the only place that says where data
  comes from. Each file is fetched once at startup. It would be replaced by an API URL
  when the page is hosted. See [ROADMAP.md](ROADMAP.md).
- `results.json` gives the sentences and `analysis.json` adds the decisions. They are joined
  by `id`.
- `PAD = 4` must match `PAD_SECONDS` in Lambda 3, or the striped areas will not match the
  clips that were really sent.
- The only outside request is for the fonts (Inter, Unbounded and Geist Mono from Google
  Fonts). Without a connection the page still works, with fallback fonts. It sends none of
  your data anywhere.

## Limits

- It shows one video at a time, from the files in `data/`.
- Text from the data files goes through an escape function before it is shown, so a
  transcript cannot add HTML to the page.
- The stage cards use the older numbering, "Lambda 1" and "Lambda 2", for the transcript and
  visual analysis. See [ARCHITECTURE.md](ARCHITECTURE.md#naming).
- The footer lists S3, Transcribe, Lambda and Gemini. Update it when Polly or hosting are
  added.
- There is no spoken recipe yet. The plan is in [ROADMAP.md](ROADMAP.md).
