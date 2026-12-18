# Filming and measuring checklist

Use this when you record the cook and when you measure her usual amounts. The
pipeline can only be as good as what the camera and the microphone catch.

## Part 1: Filming (every video)

1. **Show each spoon, cup and bowl first.** Before cooking, hold each one up to the
   camera and have her say what it is, for example "ye mera chhota chammach hai".
   The transcript picks this up, and the recipe agent uses it for later amounts.
2. **Fix the camera.** Prop it up so it does not move. Show the pan and her hands
   together, with hands and spoon in view when she adds something.
3. **Good light.** No glare on the pan and no shadow over the spoon.
4. **Add one thing at a time.** In the halwa video the milk powder, cardamom and ghee
   went in together, which is hard to match with the words.
5. **Pause when adding.** Hold the spoon or hand over the pan for a second, and
   have her say the ingredient and the amount aloud, even "thoda sa".
6. **Show "thoda sa" first.** Before she adds a pinch or a handful, have her hold it up
   to the camera for a second.
7. **Say cooking times and looks aloud**, for example "3-4 minute" or "jab doodh
   sookh jaye".
8. **Say numbers slowly and clearly.** The speech recogniser was unsure of "दो" (2)
   twice in the halwa video. Turn off fans and other noise.
9. **File name:** letters, numbers, `.`, `_` and `-` only, ending in `.mp4`, for
   example `dadi_halwa.mp4`.

## Part 2: Measuring her usual amounts (once per cook)

Her "thoda sa" is not the same as anyone else's, so measure it. The results go in
[recipe_agent/calibration.json](../recipe_agent/calibration.json).

The AI does not need her exact word. If she later says "zara sa", "thodi si" or "ek
chutki", it reads the table and picks the row that means about the same. That only
works if each row says **how much**, **how much it varies** and **how she takes it**,
and if the table has several sizes to compare. So measure carefully, and measure more
than the six or eight words in the file.

### What you need
- measuring spoons (1/8, 1/4, 1/2 and 1 tsp, and 1 tbsp), a measuring cup
- a small plate or bowl, a pen and paper, a phone to film with
- the real ingredients she will use. Never practise with a substitute, because
  powders weigh differently.
- a kitchen scale, if you have one. Most only read to 1 g, which is too coarse for a
  pinch, so spoons are usually better.

No measuring spoons? A medicine dosing spoon holds 5 ml (1 tsp), and 1 tbsp is 15 ml.

### How to measure one row
1. **Set up the camera** in the same place as for cooking. Film every try.
2. **Say the batch size.** Amounts depend on it, so note it, for example "for 1 kg of
   carrots".
3. **Ask her to take the amount as she normally would**, onto the small plate or
   into her own spoon. Do not show her the measuring spoon first and do not tell her
   what you are measuring. Say only "put thoda sa elaichi".
4. **Then measure it.** Tip it into the measuring spoon or cup without pressing it
   down. Note how full it is, and whether it was level or heaped. Round to the nearest
   1/8 tsp for spoons, or 5 ml for cups.
5. **Repeat 3 times,** with a fresh amount each time.
6. **Write down the three results.** The middle one goes in `amount`. The smallest
   and largest go in `range`, for example `"1/8 to 1/4 tsp"`.
7. **Write `how`:** the fingers, palm, spoon or bowl she used, and whether the amount
   was level or heaped, for example `"three fingertips, level"`, `"whole palm, heaped"`,
   `"her small steel spoon, heaped"`.
8. **Write the batch size** after the `how`, for example `"... for 1 kg carrots"`.

### Measure a ladder, not single points
An AI can only compare a new word with words it has seen. For each kind of
ingredient, measure **small, medium and large** amounts and all the words she uses
for them:

| Kind | Size words to measure (her own words) | Ingredients to use |
|---|---|---|
| Fine powder | pinch, thoda sa, thoda zyada, ek chammach | cardamom, salt, any spice she uses |
| Chopped or whole solids | thode se, mutthi bhar, bhar ke | chopped almonds and cashews, raisins |
| Ghee, oil, milk | thoda, ek chammach, ek kati, ek kap | ghee, milk |

1. Ask: "Isko aur kya bolti ho?" and write down every other word she gives. Measure
   each one as its own row.
2. Do a "bahut thoda" and a "thoda zyada" too, so that words between the main ones have
   something on both sides to compare with.
3. Add each new word as a new row in `calibration.json`, with the same fields.

### Check that her amounts are steady
Repeat two of the rows the next day. If the middle result moves by more than half,
her amount isn't steady. Keep the `range` wide. The recipe will then say "please
check" more often, which is the honest answer.

### Fill in the file
Replace `null` with your result in quotes. Keep the commas and quote marks exactly as
they are. This shows the layout only, not real numbers:

```json
{"term": "थोड़ा सा", "ingredient": "cardamom powder", "how": "three fingertips, level, for 1 kg carrots", "range": "1/8 to 1/4 tsp", "amount": "1/4 tsp"},
```

Rows with no `amount` are ignored. Then rebuild and upload the zip. The amounts only
reach AWS when you do:

```
python recipe_agent/build.py
```

then **Lambda -> `recipe_agent` -> Code -> Upload from -> .zip file**.

### What the recipe will show
- Her exact word for that ingredient: "(her usual measure)".
- A similar word: "(matched to her measure for a similar word)" and "please check".
- No similar row: the usual estimate from the video, as before.

These amounts are for her kitchen only. A different cook needs a new file.

## Part 3: Reference photos (shown to the AI with every clip)

Photos of her own spoons, bowls and dishes help the AI judge amounts and what
"thick" looks like in her kitchen. Use **at most 8**: each photo adds cost to every
clip.

### What to photograph
Use the same camera, the same light and the same plain background for all of them.
Hold each item from above, with the measuring spoon or cup next to it for size.

| # | Photo | Why |
|---|---|---|
| 1 | Her everyday spoon, empty, next to a measuring teaspoon and tablespoon | Shows how big her spoon is |
| 2 | Her spoon with 1/4 tsp of powder (cardamom if you have it) | Fill level |
| 3 | Her spoon with 1 tsp of the same powder | Fill level |
| 4 | Her spoon with 1 tbsp of ghee | Fill level |
| 5 | Her small bowl filled the way she normally does, next to a measuring cup | Size of her bowl |
| 6 | Her cup filled the way she normally does, next to a measuring cup | Size of her cup |
| 7 | The dish when it is `thick` (for halwa: after the milk is absorbed) | What her "thick" looks like |
| 8 | The dish when it is `very_thick` (for halwa: ready to serve) | What her "ready" looks like |

Weigh or measure what is in each one, so that the label is true.

### Make the photos small
Photos from a phone are too big. Open each one in **Paint**, choose **Resize**, set
the width to **800 pixels**, and save it as a `.jpg`. Each file must be under
**400 KB** or it is skipped.

### Label them
Create a file called `labels.json`. Use your own file names. The labels are shown to
the AI word for word, so say exactly what the photo shows:

```json
{
  "images": [
    {"file": "spoon-size.jpg", "label": "Her everyday spoon, empty, next to a 1 tsp and a 1 tbsp measuring spoon"},
    {"file": "cardamom-quarter-tsp.jpg", "label": "Her spoon holding 1/4 tsp of cardamom powder"},
    {"file": "halwa-thick.jpg", "label": "consistency: thick. Halwa after the milk is absorbed"}
  ]
}
```

For the dish photos, start the label with the word from the list below, as in the
last line.

### Upload them
1. In S3, open `halwavideo`, create a folder called `reference`, and upload the
   photos and `labels.json` into it.
2. Let Lambdas 3 and 4 read the folder. In the inline policy of each role, add this to
   the list under `s3:GetObject`:
   `arn:aws:s3:::halwavideo/reference/*`
3. Paste the new Lambda 3 code. Rebuild and upload the zip for Lambda 4.

Without the folder, everything still runs, just without the photos. The log says "No
reference photos used".

### The fixed word lists
The AI must describe the food only with these words, so the same look always gets the
same word and the answers can be scored:

| Measure | Words |
|---|---|
| Consistency | liquid, runny, loose, thick, very_thick, dry |
| Moisture | dry, slightly_moist, moist, wet, swimming |
| Texture (one or more) | smooth, grainy, strands_visible, soft, mushy, firm, crisp, sticky, crumbly, lumpy |

If it cannot see it, it says `not_visible`. The meaning of each word is in
[visual_analysis/lambda_function.py](../visual_analysis/lambda_function.py).
