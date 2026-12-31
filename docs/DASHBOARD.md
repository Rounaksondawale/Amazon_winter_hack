# Dashboard

[dashboard/index.html](../dashboard/index.html) is the demo page, named "Andaaz Se". It is
one HTML file with no build step and no libraries. The full page shows what each stage of the
pipeline produced, next to the video.

> **Current state:** the page shows, in this order, the hero, the team (00), the problem statement (01), the solution flow (02) and the result (03). The other sections below are
> being added back one by one. The full page, with the header facts, pipeline, moments and
> recipe, is in git at commit `e496479`: `git show e496479:dashboard/index.html`. The rest of
> this document describes that full page. Until those sections return, the page does not read
> any files in `data/`.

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
| 00 Team | Team name as a large animated wordmark, tagline, ten flat snowflakes scattered over the hero, pixel-art snow hills with small props on them, pixel-art snow that piles up on the team name, the hero button and the cards, a short team intro, one card per member | the `TEAM` object in the script (no data files) |
| 01 The problem | A wide cartoon kitchen scene with a control bar, where the guide tells the problem statement in four big speech bubbles with one phrase highlighted in each, changing expression with each. It is as wide as the team cards. Each line types itself out, and two and a half seconds after it finishes the next one starts by itself (Pause or Back stops this) | the `PITCH` list in the script and the pictures in `dashboard/guide/` |
| Header facts | Number of sentences, how many need the video, seconds of video watched and the share of the whole, number of unsure words | `results.json`, `analysis.json` |
| 01 Pipeline | Four stage cards (Transcribe, the transcript analysis, the visual analysis, the recipe agent), each marked DONE or WAITING depending on whether its file loaded | all four files |
| 02 Moments | The video, a timeline, the filterable transcript and a detail panel | `results.json`, `analysis.json`, `vdoanalysis.json` |
| 03 Final recipe | Ingredients with the source of each amount, steps, tips | `recipe.json` |

### The team section

Everything in the team section comes from the `TEAM` object at the top of the script, so the
HTML does not need to change:

- `name`, `tagline`, `intro`: the wordmark, the line under it and the short team intro. A long
  name shrinks to fit one line. The team name is `No_Time`, all in the dark blue of the page text
  (`--fg`). Snow piles on every letter, including the underscore.
- `members`: the two people, with details taken from their resumes. Each has `name`, `role`,
  `emoji`, `bio`, `highlight`, and optional `lead`, `photo`, `resume`, `github` and `linkedin`. Each gets its own horizontal card
  (avatar on the left, details on the right), stacked one below the other. The member with
  `lead: true` is listed first, with a "Team Lead" label and a blue edge. Without a `photo` the
  card shows initials. Links must start with `https://`.

#### The themed cards

A member with a `scene` gets an animated pixel-art theme behind their card. It is all drawn from
code (no image files).

- `scene: 'kitchen'` ([pixel-kitchen.js](../dashboard/pixel-kitchen.js)): a cook in headphones
  chopping next to a laptop, a pan on the stove, shelves, and a window onto snowy mountains. A click
  or tap tosses the pan.
- `scene: 'ride'` ([pixel-ride.js](../dashboard/pixel-ride.js)): a rider on a classic motorcycle on
  a mountain road that scrolls past. A click or tap makes the bike hop.

Both build on [pixel-scene.js](../dashboard/pixel-scene.js). Hovering speeds a scene up, it stops
while off screen, and it shows one still frame with reduced motion. Themed cards have no snow on
them. On narrow screens the art sits below the text.

#### The snowflakes

Ten flat snowflakes are spread over the team hero, in the free spaces around the text. They are
drawn by `makeSprite()` (no image files) and have no 3D effect. Each one:

- bobs up and down on its own beat, and turns slowly (each in its own direction)
- grows a little when hovered
- spins once, with a small pop, when clicked or tapped

They all share one pattern, set by `FLAKE_SHAPE` in the script (0 is a fern, 1 has diamond tips,
2 is chunky). The list is `FLAKES`. Each row is the position (% of the hero), the size in pixels,
how long one bob takes, a head start so they are not in step, how long one turn takes, and `1` if
the flake should also show on a phone (phones show four, smaller). Add or remove rows to change how
many there are. With reduced motion they stay still.

#### The pixel snow

[pixel-snow.js](../dashboard/pixel-snow.js) is a small reusable component, `PixelSnow`, with no
dependencies. It lays one canvas over an element and makes pixel-art snow fall inside it. Snow
settles on the bottom edge of the element and on the top edge of any elements you list, so it
piles up on them. [pixel-snow-demo.html](../dashboard/pixel-snow-demo.html) is a short example
that wraps a card (add `?fast` to the address to fill the piles in seconds).

```js
new PixelSnow('#card', { ledges: ['.badge', 'button'], maxDepth: 6 });
PixelSnow.mount('.person', { ledges: ['.avatar'] });   // one overlay on every match
```

On this page there is one overlay on the hero, where snow piles on the team name (each letter
follows its own outline, so it caps the flat top of the T and the point of the A), the label pill
and the button, and one on each member card, where it piles on the avatar, the emoji and the
card floor. How it works:

- The canvas has 1/3 of the CSS size (`pixelScale`), so each canvas pixel is a chunky square.
  Flakes are 1 or 2 pixel squares in three depth layers: far ones are small, slow and faint,
  near ones are bigger, faster and whiter.
- Each surface (the floor, and each ledge) has a height map: for every pixel column, how many
  pixels of snow lie there. A flake stops when it reaches the top of the pile in its column, then
  slides sideways if a neighbouring pile is 2 or more pixels lower, then adds one pixel. A pile
  that has reached its cap makes new flakes melt instead. A full ledge lets most flakes slide off
  and keep falling, so letters under the label still get snow. Round elements get a curved top edge
  from their `border-radius`, so snow forms a cap on an avatar and slides down its sides. A few
  settled pixels melt or blow off at random, so the piles keep changing.
- `glyphs` takes selectors of single-letter elements (the wordmark's `.ch` spans). Each letter
  is painted on a scratch canvas in its own font, and the highest inked pixel in each column
  becomes that column's surface. Columns with no ink, such as the gap in an E, hold no snow.
- **Wiping:** with the `wipe` option (the brush radius in canvas pixels, 8 on the hero and 6 on the
  cards) moving the pointer over the snow sweeps the piles away, even along a fast stroke, in a puff of
  flying snow bits, and pushes the falling flakes aside. A press with a finger does the same. Right
  after a wipe it snows harder for about 25 seconds, so the piles grow back within a quarter of a
  minute. The pointer is read from the page, not from the canvas, so the overlay still takes no
  clicks. With reduced motion the piles are still wiped, without the puff, and do not grow back.
- The loop stops while the tab is hidden or the element is off screen, and the overlay is rebuilt
  when the layout is resized, keeping the snow. The overlay does not take clicks or text
  selection.
- All the options (`density`, `maxDepth`, `ledgeDepth`, `glyphs`, `glyphDepth`, `speed`, `wind`, `colors`, `pixelScale`,
  `prefill`, `melt`, `wipe`) are listed in the comment at the top of `pixel-snow.js`. The page starts
  each pile at 35% (`prefill`) so it is not bare on load. Without that, a pile takes about a
  minute to form.

#### The snow hills

[pixel-terrain.js](../dashboard/pixel-terrain.js) is a second small component, `PixelTerrain`. It
draws a band of pixel-art snow hills in a canvas that fills an element, here the `#terrain` div
at the bottom of the hero, under the button. It also stands small pixel-art props on the
hills, a retro computer, a coffee cup, a bowl of gajar halwa, a notebook with a pencil and a green
play button, because this project turns cooking videos into recipes:

```js
new PixelTerrain('#terrain', { seed: 7 });
```

- Three layers of hills are painted back to front (far pale blue, middle lighter, near white).
  Each layer has a height map, one whole number per pixel column for where the hill starts, built
  from a couple of sine waves. Rounding to whole numbers is what gives the crest its pixel stair
  steps. Short horizontal streaks and a shaded pixel on each downward step finish the look.
- The canvas has 1/3 of the CSS size, like the snow, so the pixels are chunky. The sky shows
  through above the hills, so the hero's blue gradient is the background. The hills stay where
  they are when the window is resized, and the same `seed` always gives the same hills.
- Each prop is a small grid of letters (one letter per pixel, looked up in a palette) in the
  `SPRITES` list at the top of the file. Before the hills are painted the ground under a prop is
  levelled into a shelf, the prop is painted right after its own hill, and a little snow drift is
  drawn over its feet. Nearer hills cover it, which gives the depth. The `props` option says which
  sprite stands where (`at` is a share of the width) and on which hill. A prop is left out when
  it would overlap another or has no room above its hill, so a phone shows two of the five.
- A second canvas on top holds the little animations, about 10 frames a second: steam from the
  cup and the halwa, a blinking cursor on the computer and a twinkle on the badge. It stops while
  the tab is hidden or the page is scrolled away, and for reduced motion it shows one still frame.
- The terrain sits above the snow layer (`z-index` 6 against 5), so flakes fall behind the hills.
  The near layer is white and ends at the bottom of the hero.
- Options: `pixelScale`, `seed`, `fps`, `layers` (base height, waves and colours of each layer)
  and `props` are listed in the comment at the top of the file. The height of the band is the `.terrain` rule in
  the style block.

For visitors who ask their system for reduced motion, the flakes, the falling snow and the
wordmark stay still, and the piles are shown as a still picture. The hills are drawn once, and
their steam and cursor show one still frame.

### The result section

[result.js](../dashboard/result.js) shows the finished recipe, plays its audio and shows a photo of the dish. Copy the
files out of the bucket by hand; until `data/recipe.json` exists, the section lists what is missing.

| From the bucket | To |
|---|---|
| `recipes/<job>.json` | `dashboard/data/recipe.json` |
| everything in `audio/<job>/` | `dashboard/data/audio/` |
| your own photo of the dish (optional) | `dashboard/photos/dish.jpg` |

### The data flow block

[pipeline-flow.js](../dashboard/pipeline-flow.js) draws the whole pipeline as an AWS architecture diagram (compact cards on phones) that fits one screen, with
the file passed from each step to the next. It is section 02 on the page, below the problem statement; the usage is in
the comment at the top of the file. [pipeline-flow-demo.html](../dashboard/pipeline-flow-demo.html)
shows it on its own. The text of each step is in the `STEPS` list. It describes the pipeline and
reads no data. The same flow as a diagram is in [DATA_FLOW.md](DATA_FLOW.md).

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
