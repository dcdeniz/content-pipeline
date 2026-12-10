---
name: content-pipeline
description: Edit a raw talking-head video into a finished, branded, captioned social clip with the content-pipeline MCP tools — transcribe, cut to speech only (no silence, breaths or stutters), add graphics and real app screens on the words that say them, review every frame, render and verify. Use when someone gives a video (and a sentence about its purpose) and asks to edit it, cut it, caption it or turn it into a post.
---

# content-pipeline

Every video goes through the same seven steps, in this order, every time. The MCP server
enforces the order: a tool called early refuses and names the step that's missing, and
redoing a step clears the steps after it. Every result ends with the next step.
`cp_status` shows the checklist for a job.

| # | Tool | What you do |
|---|---|---|
| 1 | `cp_start` | Start the job: video path, purpose sentence, optional music and brand |
| 2 | `cp_transcript` → `cp_confirm_cuts` | Read every line; add restarts, flubbed takes, false starts |
| 3 | `cp_apply` | Cut to speech only; returns the edited script with times |
| 4 | `cp_script`, `cp_screens` → `cp_set_beats` | Plan the graphics on the words that say them |
| 5 | `cp_build` | Build; it must pass every check |
| 6 | `cp_review` → `cp_approve` | Look at every frame; fix and rebuild until right |
| 7 | `cp_render` | Render and verify; give the person the file |

Don't skip, reorder or improvise around a step. If a tool refuses, do what it says.

## Before the first video on a machine

- `cp_setup_check`: every missing tool comes with its install line.
- `cp_brand_status`: the build refuses a brand older than the product's current design.
  - Newdryve: `cp_brand_sync` (first time: `repo` = path to a Newdryve clone).
  - Any other product: `cp_brand_create`.
- Never take brand material (screens, colours, logos, fonts) from a local checkout,
  store screenshots or memory.

## 1. Start

`cp_start { video, purpose, music?, brand? }`.

- It prints the purpose beside the opening sentences, with how many of its words are actually
  said. If the person's sentence was an example or doesn't match what is said, tell them and
  use the real purpose.
- Read every `gap-fill` and `WARNING` line. A speech region with no words would be cut as
  silence: say so before going on.

## 2. Cuts

The scripts already cut fillers, repeated words and phrases, and cut-off words. Silence and
breaths go in step 3. Read `cp_transcript` fully, then add with `cp_confirm_cuts`:

- **Flubbed takes**: a sentence abandoned and said again. Cut the failed attempt; keep the
  last complete take.
- **Restarts**: "Do you need an instructor? Do you need an instructor of the same gender…"
  Cut the first, shorter one.
- **False starts** the detector missed ("Everyone's up. Everyone's unique.").

Write each as `{ text: <exact words as printed>, at: <start seconds>, reason }`. If a cut
doesn't match, the tool says so: fix the text. Use `keep_auto` to keep an automatic cut
that was meant.

## 3. Apply

`cp_apply` keeps only stretches where the speaker is talking: no silence, no breaths, no
pauses to read the script. Nothing longer than 0.7 s is left. It also conforms the video,
sets loudness to −16 LUFS and tracks the face. If it lists words `still in the edit`, look at them.

## 4. Beats

Read `cp_script` (sentences with times on the edited timeline) and `cp_screens` (the
brand's real app screens and their named regions). Then call `cp_set_beats` with the plan.

- **Land every graphic on the words that say it.** Items, bars and highlights take an `at`
  time for the exact word.
- **Density**:
  - one stage beat (stat, bars, list, quote, phone, cta) every 6–10 s;
  - the face on screen in between, with keyword pills for short punchy lines;
  - a hook over the first 2–3 s and a cta at the end.
- **Stage beats** shrink the speaker into a face-tracked bubble. They must not overlap, and
  beats less than 0.7 s apart share one bubble.
- **Screens**: use them where the line is about the product.
  - Pick the screen by what is said.
  - Highlight the region that proves the line.
  - Never draw a fake UI.
- **Brand rules** (Newdryve's `DESIGN.md`, also applied to other brands):
  - `**phrase**` marks the one key phrase per graphic, shown as a mint highlight.
  - Sentence case.
  - Headings get no full stop (added automatically).
  - No exclamation marks or emoji.
  - About five words per line in portrait.
- **Captions** are automatic. Fix brand names and mis-hearings with
  `captions.replace: [{ from, to }]`.

## 5–7. Build, review, render

- `cp_build` must pass. If it fails, change the plan and build again.
- `cp_review` returns frames from the middle of every beat. Check each one:
  - text inside the frame and not clipped;
  - captions below the face;
  - the screen and highlight match the line;
  - nothing off-brand.
- After any style or plan change, review again: a fix to one card can break another.
- `cp_approve` only works for the build you reviewed.
- `cp_render` renders and verifies length, loudness and the absence of pauses. Give the person
  the path, and say the loudness was measured, not listened to.

## Report

Tell the person:
- what was cut (the restarts and false starts, so they can ask for one back);
- the purpose you used;
- the file path.

Never commit or upload the person's footage.
