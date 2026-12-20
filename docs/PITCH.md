# 3-minute walkthrough: Andaaz Se

## Before you present
- [ ] Add the recipe, audio and dish photo (see "The result section" in [DASHBOARD.md](DASHBOARD.md))
- [ ] Replace **[AMOUNT]** below with the elaichi amount in that recipe
- [ ] Cook the halwa beforehand and have it on the table
- [ ] Reload the page with Ctrl+F5; check speaker volume and zoom

## Timeline

| Time | On screen | Part |
|---|---|---|
| 0:00–0:14 | Hero. Touch nothing, look at them | Hook |
| 0:14–0:32 | Click **Team** | Team |
| 0:32–1:00 | Click **Problem**. Click **Next** as you start "Why does dadi's…", "So you pause…" and "Our answer…" | Problem |
| 1:00–1:07 | Click **Solution** | Three moves |
| 1:07–1:27 | Click box **1**, then **2** | Understand |
| 1:27–1:55 | Click box **3** | See |
| 1:55–2:19 | Click box **4**, then **5** | Deliver |
| 2:19–2:31 | Click **Result**, then **Hear Ingredients** (stop after about 8 seconds) | Result |
| 2:31–2:46 | Point at the highlighted elaichi line | Close the question |
| 2:46–3:00 | Look up and hold out the halwa | Ending |

## Script
*(pause)* means 1–2 seconds. Start a little slowly.

**Hook.** Quick question. Your dadi says, add "thoda sa" elaichi. How much is that? *(pause)* Keep your guess. We'll answer it before we finish.

**Team.** We're team No_Time, two final-year AI students from VIT Pune. I'm Rounak. I build the AI, and I led the team that won VOIC Hackathon 2025. Rajeshwar builds mobile and backend, and was runner-up at Srujana 2.0 this year.

**Problem.** Why does dadi's food taste so good, but ours doesn't, even when we follow every step?
Picture your first time cooking. The video says "add dry fruits". Which ones? The cook may show them, but never name them. *(pause)*
So you pause, rewind, and guess. Those little details are what we go after. Our answer is Andaaz Se.

**Three moves.** So how do we catch what nobody says? Three moves: Understand, See, Deliver. *(pause)*

**Understand.** First, Understand. You upload a cooking video. We listen to it: Amazon Transcribe turns the Hindi-English speech into text, with timings.
Then we ask: which lines don't make sense on their own? Gemini, an AI model, marks those moments. *(pause)*

**See.** Second, See. This is the part we love. We don't watch the whole video. We look only where the words fall short. *(pause)*
In our gajar ka halwa video, the cook says, "add dry fruits and serve". Our system asks, "Which dry fruits?" *(pause)* Then it looks at the video to find out.

**Deliver.** Third, Deliver. An AI agent writes the full recipe, and our code checks it. Then it becomes Hinglish, and Amazon Polly reads it aloud, so your eyes stay on the kadhai, not the screen.
It all runs on AWS. Each step saves a file, and that file wakes up the next one.

**Result.** Here's what comes out. Listen. *(play about 8 seconds)*

**Close the question.** Now, remember my question? How much is "thoda sa"? *(pause)* For this halwa, our recipe says: **[AMOUNT]**.
And this is that halwa. I cooked it following our recipe.

**Ending.** Recipes live in people's hands, not on paper. Someday dadi may not be there to ask. Andaaz Se helps her andaaz stay. *(pause)* Thank you. Come, taste it.

## If you only remember this
1. Cooking videos leave out the little details.
2. Andaaz Se looks at the video where words aren't enough.
3. You get a recipe you can read and hear.

## Recovery
Running 20 seconds over? Cut "So how do we catch what nobody says?", then "So you pause… what we go after", then "This is the part we love", then play 4 seconds of audio.

| If this fails | Do this |
|---|---|
| Next button | Keep talking; the script does not depend on it |
| Clicking a box | "Follow the numbers, one to five" |
| Audio | Read the first step aloud: "Here's how it sounds" |
| You lose your place | **"In one line: when words fall short, Andaaz Se looks at the video."** |

Judge asks "Is it all AWS?": "It runs on AWS, with Gemini as our AI model for now."

## Timer checkpoints
- **0:45** in the problem, on "add dry fruits"
- **1:30** starting "See"
- **2:30** audio finishing
