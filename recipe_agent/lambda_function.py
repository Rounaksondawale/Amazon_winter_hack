"""Turn the transcript and visual details into a recipe a first-timer can follow.

A Strands agent lines up what the cook says with what the cook does. When
something is still unclear it looks at the video again with the look_at_video tool.

Trigger: S3 object created, prefix vdoanalysis/, suffix .json
Reads:   vdoanalysis/<name>.json, analysis/<name>.json and the original video
Writes:  recipes/<name>.json and recipes/<name>.md

Her usual amounts come from calibration.json, which build.py puts in the zip.
Needs packages, so build and upload recipe_agent.zip with build.py.
Runtime: Python 3.12, x86_64.

Environment variables:
  GEMINI_API_KEY   required
  GEMINI_MODEL     default gemini-3.8-flash
"""
import json
import os
import urllib.parse
from typing import Literal, Optional

import boto3
from pydantic import BaseModel, Field
from pydantic.json_schema import SkipJsonSchema
from strands import Agent, tool
from strands.models.gemini import GeminiModel
from strands.tools.executors import SequentialToolExecutor

import visual_analysis as visual  # Lambda 3's code, added to the zip by build.py

MAX_LOOKS = 6  # how often the agent may look at the video again
MAX_LOOK_SECONDS = 30
SILENCE_SECONDS = 5  # pauses at least this long are shown to the agent

CALIBRATION_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "calibration.json")

# Spoken number words. If the speech recogniser was unsure of one, the amount is doubtful.
NUMBER_WORDS = {"एक", "दो", "तीन", "चार", "पांच", "पाँच", "छह", "छः", "सात", "आठ", "नौ", "दस",
                "आधा", "आधी", "आधे", "डेढ़", "ढाई", "सवा"}

s3 = boto3.client("s3")

SYSTEM = """You turn a home cook's running commentary into a recipe that someone cooking for the first time can follow. The cook, often a grandmother, speaks Hindi mixed with English and cooks by andaaz (by feel). Write the recipe in simple English. Keep familiar Hindi names in brackets, for example "cardamom powder (elaichi)".

You get every sentence with its time in seconds, the words the speech recogniser was unsure about, and what a vision model saw around some of the sentences. You also get the long silent pauses.

Line up the words with the actions. An action can come before, during or after the words about it. Clips overlap, so the same action can appear in more than one: list it once.

Choose each amount in this order:
1. The cook says both the number and the unit: use it exactly, amount_source "spoken". Set needs_check to true if you are unsure of it.
2. The amount is vague ("thoda sa"), or shown by hand: use what the video shows, amount_source "video". If it is a gesture with no measure, write it as she shows it, for example "a small handful" or "a pinch", and do not convert it to spoons or cups unless a spoon is clearly visible. Put the gesture in the note.
3. Neither works: give a typical amount for this dish and quantity, amount_source "suggested", needs_check true.
For "chammach" without a size, keep the spoken number, take teaspoon or tablespoon from the video and use amount_source "video", because she did not say the unit.
If she names the size of her spoon, cup or bowl ("yeh mera chhota chammach hai"), use that size for later amounts.

Use look_at_video when a clip failed, when an amount or a doneness cue is still missing, when two clips disagree, or when a silent pause may hide a step. Do not use it for things you already know.

Timing:
- cooking_time is how long the step cooks. If the cook says it ("3 se 4 minute"), use it exactly, time_source "spoken". If a cooking step has no spoken time, give a typical time for this dish and quantity, time_source "suggested". Leave both empty for steps that need no waiting, such as adding an ingredient.
- start_when is the cue to begin the step, if there is one: a time ("after about 10 minutes"), a look ("when the milk has almost dried up"), or both. Use what the cook said or the video showed.
- Never work out a cooking time from the video times. The video may be cut, so minutes of cooking can last seconds on screen.

Evidence:
- Every ingredient, step and tip has sentence_ids: the ids of the sentences it comes from. Use [] only for something known from the video alone, or our suggestion.
- Include only what the cook said or the video showed. Do not add heat, preparation (peeling, washing, cutting), pan size, or any detail she did not give. Tips are only advice the cook gives. If she gives none, tips is empty. Do not explain why something works unless she does.

Style, for someone cooking for the first time:
- One action per step, in the order it happens. If she adds three things together, make three steps in the order the video shows.
- Short, plain sentences. No fancy words.
- In look_for, say exactly how the food should look before moving on, for example how the carrots look before the milk goes in.
- Leave out greetings and "follow the channel". Never present a guess as something the cook said or did.

An example of the style only, for a different dish. Do not copy it:
{"instruction": "Add the cumin seeds to the hot ghee.", "cooking_time": "30 seconds", "time_source": "spoken", "look_for": "The seeds turn darker and crackle.", "sentence_ids": [4], "video_time": 41.2}"""


class Ingredient(BaseModel):
    name: str
    amount: str
    amount_source: Literal["spoken", "video", "calibrated", "calibrated_similar", "suggested"]
    needs_check: bool = Field(description="True when the amount is doubtful")
    note: Optional[str] = Field(None, description="Gesture, form, or why it needs a check")
    sentence_ids: list[int] = Field(description="Ids of the sentences this comes from, [] if none")


class Step(BaseModel):
    start_when: Optional[str] = Field(None, description="Cue to begin: a time, a look, or both")
    instruction: str
    cooking_time: Optional[str] = Field(None, description='How long to cook, e.g. "3 to 4 minutes"')
    time_source: Optional[Literal["spoken", "suggested"]] = None
    look_for: Optional[str] = Field(None, description="How the food looks when this step is done")
    video_time: float = Field(description="Seconds into the video where this step happens")
    sentence_ids: list[int] = Field(description="Ids of the sentences this step comes from, [] if none")
    her_words: SkipJsonSchema[Optional[str]] = None  # filled in by check_recipe, never by the model


class Tip(BaseModel):
    text: str
    sentence_ids: list[int] = Field(description="Ids of the sentences where the cook gives this tip")


class Recipe(BaseModel):
    """The finished recipe."""

    title: str
    ingredients: list[Ingredient]
    steps: list[Step]
    tips: list[Tip] = Field(description="Tips the cook gives, empty if none")


def calibration_text():
    """Her measured amounts for vague terms, as a prompt section. Empty if none are filled in."""
    try:
        with open(CALIBRATION_FILE, encoding="utf-8") as f:
            measures = json.load(f)["measures"]
    except FileNotFoundError:
        return ""
    lines = []
    for m in measures:
        if m.get("amount"):
            how = f' (taken {m["how"]})' if m.get("how") else ""
            spread = f', varies {m["range"]}' if m.get("range") else ""
            typical = " [typical value, not measured in her kitchen]" if m.get("measured") is False else ""
            lines.append(f'- "{m["term"]}" for {m["ingredient"]}{how}: {m["amount"]}{spread}{typical}')
    if not lines:
        return ""
    return (
        "\n\nHer measured amounts, from her own kitchen. When she uses one of these words for "
        'that ingredient, use the measured amount with amount_source "calibrated". This beats an '
        "estimate from the video.\n"
        "If she uses a different word that means about the same, or the same word for a similar "
        "ingredient (another fine powder, another chopped nut), match by meaning and not by "
        "spelling, in Hindi, English or mixed. Pick the closest row by size of the amount, kind of "
        "ingredient and how she takes it, and adjust if the word is clearly bigger or smaller. Use "
        'amount_source "calibrated_similar" and say in the note which row you matched. If no row '
        "is close, ignore this list.\n"
        "Rows marked [typical value] are our defaults, not her measures: for those rows always use "
        'amount_source "suggested", also when the word is only similar.\n' + "\n".join(lines)
    )


def read_json(bucket, key):
    return json.loads(s3.get_object(Bucket=bucket, Key=key)["Body"].read())


def build_prompt(sentences, sections):
    seen = {x["id"]: x for x in sections}
    timeline, pauses, last_end = [], [], 0.0
    for s in sentences:
        if s["start"] - last_end >= SILENCE_SECONDS:
            pauses.append({"start": last_end, "end": s["start"]})
        last_end = s["end"]

        entry = {k: s.get(k) for k in ("id", "start", "end", "text", "low_confidence_words")}
        if s["id"] in seen:
            x = seen[s["id"]]
            entry["question"] = x["question"]
            entry["video"] = x["visual"] or "CLIP FAILED, not seen yet"
        timeline.append(entry)
    return json.dumps({"sentences": timeline, "silent_pauses": pauses}, ensure_ascii=False)


def make_recipe(bucket, video_key, sentences, sections, context):
    transcript = "\n".join(f"[{s['start']:.1f}-{s['end']:.1f}s] {s['text']}" for s in sentences)
    file = None
    looks = 0

    @tool
    def look_at_video(start: float, end: float, question: str) -> str:
        """Watch one part of the cooking video and answer a question about it.

        Args:
            start: Start of the part, in seconds. Start a few seconds before the words.
            end: End of the part, in seconds. At most 30 seconds after start.
            question: One specific question, e.g. "How much cardamom is in her fingers?"
        """
        nonlocal file, looks
        if looks >= MAX_LOOKS:
            return "No looks left. Write the recipe with what you have."
        if context.get_remaining_time_in_millis() / 1000 < visual.REPLY_TIMEOUT + 180:
            return "No time left. Write the recipe with what you have."
        looks += 1
        print(f"Look {looks}: {start}-{end}s {question}")
        try:
            if file is None:
                file = visual.upload_video(bucket, video_key)
            start = max(0.0, start)
            end = min(end, start + MAX_LOOK_SECONDS)
            sentence = {"id": f"look-{looks}", "text": "(see the question)", "question": question}
            seen = visual.analyse_clip(file, sentence, start, end, transcript)
            return json.dumps(seen, ensure_ascii=False)
        except Exception as e:  # the recipe can still be written without this look
            print(f"[ERROR] look {looks}: {e}")
            return f"Could not watch this part: {str(e)[:200]}"

    agent = Agent(
        model=GeminiModel(
            client_args={"api_key": os.environ["GEMINI_API_KEY"].strip()},
            model_id=visual.GEMINI_MODEL,
        ),
        system_prompt=SYSTEM + calibration_text(),
        tools=[look_at_video],
        tool_executor=SequentialToolExecutor(),  # one look at a time, so one upload
        callback_handler=None,
    )
    try:
        result = agent(build_prompt(sentences, sections), structured_output_model=Recipe)
    finally:
        if file:
            visual.delete_video(file)
    return result.structured_output


def doubtful_number(word):
    return word.strip() in NUMBER_WORDS or any(c.isdigit() for c in word)


def add_note(ingredient, text):
    ingredient.note = f"{ingredient.note}. {text}" if ingredient.note else text


def check_recipe(recipe, sentences):
    """Check the model's work in code: drop unsupported tips, flag doubtful amounts, add her words."""
    by_id = {s["id"]: s for s in sentences}

    for i in recipe.ingredients:
        i.sentence_ids = [n for n in i.sentence_ids if n in by_id]
        if i.amount_source in ("suggested", "calibrated_similar"):
            i.needs_check = True
        elif i.amount_source == "spoken":
            heard = [w for n in i.sentence_ids for w in by_id[n].get("low_confidence_words", [])]
            if not i.sentence_ids:
                i.needs_check = True
                add_note(i, "No sentence found for this amount")
            elif any(doubtful_number(w) for w in heard):
                i.needs_check = True
                add_note(i, "The speech recogniser was unsure of this number")

    for step in recipe.steps:
        step.sentence_ids = [n for n in step.sentence_ids if n in by_id]
        step.her_words = " ".join(by_id[n]["text"] for n in step.sentence_ids) or None

    recipe.tips = [t for t in recipe.tips if any(n in by_id for n in t.sentence_ids)]


def to_markdown(recipe):
    lines = [f"# {recipe.title}", "", "## Ingredients", ""]
    for i in recipe.ingredients:
        line = f"- **{i.name}:** {i.amount}"
        if i.amount_source == "video":
            line += " (estimated from the video)"
        elif i.amount_source == "calibrated":
            line += " (her usual measure)"
        elif i.amount_source == "calibrated_similar":
            line += " (matched to her measure for a similar word)"
        elif i.amount_source == "suggested":
            line += " (our suggestion, not shown)"
        if i.needs_check:
            line += " ⚠️ please check"
        if i.note:
            line += f". {i.note}"
        lines.append(line)

    lines += ["", "## Steps", ""]
    for n, step in enumerate(recipe.steps, 1):
        minutes, seconds = divmod(int(step.video_time), 60)
        lines.append(f"{n}. {step.instruction} *(video {minutes}:{seconds:02d})*")
        if step.start_when:
            lines.append(f"   - **Start when:** {step.start_when}")
        if step.cooking_time:
            note = " (our suggestion, go by the look)" if step.time_source == "suggested" else ""
            lines.append(f"   - **Time:** {step.cooking_time}{note}")
        if step.look_for:
            lines.append(f"   - **Look for:** {step.look_for}")
        if step.her_words:
            lines.append(f"   - **She says:** {step.her_words}")

    if recipe.tips:
        lines += ["", "## Tips", ""] + [f"- {t.text}" for t in recipe.tips]
    return "\n".join(lines) + "\n"


def lambda_handler(event, context):
    record = event["Records"][0]["s3"]
    bucket = record["bucket"]["name"]
    key = urllib.parse.unquote_plus(record["object"]["key"])

    if not (key.startswith("vdoanalysis/") and key.endswith(".json")):
        print(f"Skipping {key}")
        return {"statusCode": 200, "body": json.dumps("skipped")}

    name = key.split("/", 1)[1]
    seen = read_json(bucket, key)
    sentences = read_json(bucket, f"analysis/{name}")["sentences"]

    visual.load_references(bucket)  # her labelled photos, used whenever the agent looks at the video
    recipe = make_recipe(bucket, seen["video"], sentences, seen["sections"], context)
    check_recipe(recipe, sentences)

    out = f"recipes/{name.removesuffix('.json')}"
    s3.put_object(
        Bucket=bucket,
        Key=f"{out}.json",
        Body=json.dumps(recipe.model_dump(), ensure_ascii=False, indent=2).encode("utf-8"),
        ContentType="application/json; charset=utf-8",
    )
    s3.put_object(
        Bucket=bucket,
        Key=f"{out}.md",
        Body=to_markdown(recipe).encode("utf-8"),
        ContentType="text/markdown; charset=utf-8",
    )
    print(f"Wrote {out}.json and {out}.md")
    return {"statusCode": 200, "body": json.dumps(f"{out}.md")}
