# Recipe agent (Lambda 4)

Turns the transcript and the visual details into a recipe that someone cooking for the
first time can follow. Code: [recipe_agent/lambda_function.py](../recipe_agent/lambda_function.py).

| | |
|---|---|
| Trigger | S3 object created, prefix `vdoanalysis/`, suffix `.json` |
| Reads | `vdoanalysis/<job>.json`, `analysis/<job>.json`, the original video if the agent looks again, `reference/` if present |
| Writes | `recipes/<job>.json` and `recipes/<job>.md` |
| Runtime | Python 3.12, x86_64, built as a zip with [build.py](../recipe_agent/build.py) |
| Timeout | 15 minutes |
| Environment | `GEMINI_API_KEY` (required), `GEMINI_MODEL` (default `gemini-3.8-flash`) |
| Packages | `strands-agents[gemini]==1.70.0` (brings pydantic) |

## What happens on one run

1. **Load.** Reads the visual details and the sentences, and loads the reference photos so
   they are ready if the agent looks at the video.
2. **Build the prompt.** One JSON document with every sentence (`id`, `start`, `end`,
   `text`, `low_confidence_words`). For flagged sentences it adds the question and what
   the vision model saw, or `CLIP FAILED, not seen yet`. It also lists silent pauses of 5
   seconds or more, because a long pause can hide a step.
3. **Run the agent.** A Strands `Agent` with the Gemini model, the system prompt plus the
   calibration section, and one tool, `look_at_video`. It must answer in the shape of the
   `Recipe` model (structured output).
4. **Check the result in code** (`check_recipe`).
5. **Save** the JSON and a Markdown copy.

## The system prompt in short

The prompt is in `SYSTEM` in the code. Its rules:

- Write simple English. Keep familiar Hindi names in brackets, such as "cardamom powder (elaichi)".
- Line up words and actions. An action can come before, during or after the words about it.
  Clips overlap, so list an action once.
- **Amounts, in this order:**
  1. The cook says number and unit: use it exactly. Source `spoken`.
  2. The amount is vague or shown by hand: use what the video shows. Source `video`. A
     gesture with no measure stays a gesture ("a small handful", "a pinch") unless a
     spoon is clearly visible.
  3. Neither: a typical amount for this dish, source `suggested`, `needs_check` true.
  - "Chammach" with no size: keep the spoken number, take teaspoon or tablespoon from the
    video, source `video`.
  - If she names the size of her spoon, cup or bowl, use that size for later amounts.
- **Timing:** `cooking_time` is how long the step cooks. Spoken times are used exactly
  (`spoken`). A cooking step with no spoken time gets a typical time (`suggested`).
  `start_when` is the cue to begin. Never work out a cooking time from the video times,
  because the video may be cut.
- **Evidence:** every ingredient, step and tip lists the `sentence_ids` it comes from. Use
  `[]` only for something known from the video alone, or our suggestion. Include only what the
  cook said or showed. No added heat, preparation or pan size. Tips are only advice she
  gives, so `tips` is empty if she gives none.
- **Style:** one action per step, short plain sentences, and in `look_for` say exactly how
  the food should look before moving on. No greetings, no "follow the channel".

## The look_at_video tool

The agent may watch part of the video again. It is told to use it when a clip failed, when
an amount or a doneness cue is still missing, when two clips disagree, or when a silent
pause may hide a step.

| Limit | Value | Why |
|---|---|---|
| Looks per run | 6 (`MAX_LOOKS`) | Each look is a Gemini call on video |
| Length of one look | 30 seconds (`MAX_LOOK_SECONDS`) | Keeps a clip short and cheap |
| Time left | needs more than 8 minutes | A reply can take 5 minutes, plus 3 to finish |
| Parallel looks | none (`SequentialToolExecutor`) | The video is uploaded to Gemini once and reused |

The tool reuses Lambda 3's own functions (`upload_video`, `analyse_clip`, `delete_video`),
which build.py copies into the zip as `visual_analysis.py`. So a look returns the same
structured details as a Lambda 3 clip, and uses the reference photos too. If a look fails or
there are no looks or time left, the tool returns a short message and the agent writes the
recipe with what it has. The uploaded video is deleted from Gemini when the run ends.

## Her usual amounts (calibration)

[calibration.json](../recipe_agent/calibration.json) holds her measured amounts for vague
words. The code turns each row with an `amount` into a line in the prompt:

```
- "थोड़ा सा" for cardamom powder (taken three fingertips, level, for 1 kg carrots): 1/4 tsp, varies 1/8 to 1/2 tsp [typical value, not measured in her kitchen]
```

| Field | Meaning |
|---|---|
| `term` | her word |
| `ingredient` | what it was measured for |
| `how` | how she takes it, and the batch size |
| `amount`, `range` | the middle result and the spread over repeated measures |
| `measured` | `false` means a typical value, not measured in her kitchen. Delete the line once you measure it. |

Rules the prompt gives the agent:

- Her exact word for that ingredient: use the row. Source `calibrated`.
- A different word with about the same meaning, or the same word for a similar ingredient:
  match by meaning (Hindi, English or mixed), pick the closest row, and say in the note
  which row. Source `calibrated_similar`.
- A row marked as a typical value is never presented as hers. It always becomes `suggested`.
- No close row: ignore the list.

**Today every row has `measured: false` or no amount**, so no amount is labelled `calibrated`
yet. Measuring is described in [FILMING_AND_MEASURING.md](FILMING_AND_MEASURING.md). Rebuild
and upload the zip after any change to the file.

## Checks done in code

After the agent answers, `check_recipe` does not trust it:

| Check | Result |
|---|---|
| A `sentence_id` that does not exist | removed from the ingredient or step |
| Amount source `suggested` or `calibrated_similar` | `needs_check` set to true |
| Amount source `spoken` with no sentence | `needs_check` true, note "No sentence found for this amount" |
| Amount source `spoken` and the linked sentences contain a low-confidence number word or any digit | `needs_check` true, note "The speech recogniser was unsure of this number" |
| Every step | `her_words` filled from the linked sentences. The model never writes it. |
| A tip with no valid sentence | dropped |

The number words checked are the Hindi numbers one to ten, half (आधा, आधी, आधे), one and a
half (डेढ़), two and a half (ढाई) and one and a quarter (सवा). They are listed in
`NUMBER_WORDS` in the code. A digit in a doubtful word also counts.

## Output

`recipes/<job>.json` follows the `Recipe` model. The field list is in
[ARCHITECTURE.md](ARCHITECTURE.md#recipesjobjson).

`recipes/<job>.md` is the readable copy. Each ingredient says where its amount came from:

| `amount_source` | Shown in the Markdown as |
|---|---|
| `spoken` | nothing, the amount is as she said it |
| `video` | (estimated from the video) |
| `calibrated` | (her usual measure) |
| `calibrated_similar` | (matched to her measure for a similar word) |
| `suggested` | (our suggestion, not shown) |

Doubtful amounts get "please check". Each step shows its time in the video, then, when
present, **Start when**, **Time** (with "our suggestion, go by the look" for suggested
times), **Look for** and **She says**. Tips come last.

## Changing the agent

- To change the recipe's wording or rules, edit `SYSTEM`.
- To add a field, add it to the `Ingredient`, `Step`, `Tip` or `Recipe` model, add a line to
  the prompt, and show it in `to_markdown` and in the dashboard.
- To change how doubtful amounts are flagged, edit `check_recipe`. Checks in code are
  preferred to prompt rules because they cannot be ignored.
- Remember to run `python recipe_agent/build.py` and upload the zip. See
  [DEPLOYMENT.md](DEPLOYMENT.md#3-building-and-uploading-lambda-4).

## Known gaps

- The agent has not been run against several videos, so the quality of its recipes is not
  measured.
- Only one Gemini model is used, with no fallback if it is unavailable.
- Bedrock is not supported here. See [ROADMAP.md](ROADMAP.md).
