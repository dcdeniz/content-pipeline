---
name: content-pipeline
description: Edit a raw talking-head video into a finished social clip — transcribe, cut stutters/fillers/breath gaps, add word-timed captions, animated graphics and real app screens matched to what is said, music and sound. Use when the user gives a video (and a sentence about its purpose) and asks to edit it.
---

# content-pipeline

The repo is the folder holding this skill's parent (`<repo>/skill/SKILL.md`); run every
command from `<repo>`. Read `docs/MISTAKES.md` once: it lists traps the scripts do
not yet catch.

The inputs are a video file, a purpose sentence, and optionally a music track.

## 0. Brand

Before a build, the brand must match the app's current design: `build` checks and stops if not.
After any app design change, run `node pipeline/cli.mjs brand-sync`. Never take brand material
(screens, colours, logos, fonts) from a local checkout, store screenshots or memory.

## 1. Ingest

```bash
node pipeline/cli.mjs doctor      # once per machine: every FAIL line has its install command
node pipeline/cli.mjs ingest <video> --purpose "<sentence>" [--slug <name>]
```

- Ingest prints the purpose next to the opening sentences and how many of its words
  are said, with a WARNING when few are. Read the transcript (`words <slug>`) and check
  the purpose against it. If the person's sentence was an example or doesn't match
  what is said, set the real one with `node pipeline/cli.mjs purpose <slug> "<sentence>"`
  and tell them.
- Ingest prints the measured noise floor and the silence gate it chose. If pauses are not
  found (long `‹…›` gaps missing in `words`) or quiet words are clipped, re-run
  `transcribe <slug> --gate <dB>` with a higher or lower gate.
- Read every `gap-fill` and `WARNING` line. A speech region with no words means speech
  would be cut as silence: fix that before going on.

## 2. Cuts

`node pipeline/cli.mjs words <slug>` prints every word with its index. Struck-through
words (`~~…~~`) are cut. Gaps over 0.6 s are shown as `‹2.8s›`.

The scripts already cut fillers, repeated words or phrases, and cut-off words. You add,
in `jobs/<slug>/cuts.json` → `manual`:

- **Flubbed takes**: a sentence abandoned and said again. Cut the failed attempt and keep
  the last complete take.
- **Restarts**: "Do you need an instructor? Do you need an instructor of the same
  gender…" Cut the first, shorter one.
- **False starts** the detector missed ("Everyone's up. Everyone's unique.").

Write each as `{ "text": "<exact words as printed>", "at": <start seconds>, "reason": "…" }`.
They are re-found by text after any re-transcription, tolerating a word more or less
at either end (a fuzzy match is logged as `fuzzy match: … matched …`; check it). A cut that
no longer matches moves to `dropped` and `apply` stops until you fix its text or remove it
(`--allow-dropped-cuts` edits without it). Never use bare indexes. Set an `auto`
entry's `enabled: false` to keep something the detector flagged.

The cut follows the audio: only stretches where the speaker is actually talking are kept
(no silence, no breaths, no script-reading pauses), with 70 ms before and 100 ms after
each. Never leave a pause over 0.7 s. `settings.pre` / `settings.post` change the padding,
`settings.gate` overrides the measured speech gate (dB), and `settings.mode: "words"`
falls back to the old word-timestamp cutting (`gapWithin` / `gapSentence`).

Run `cuts <slug>` to see the result, then:

```bash
node pipeline/cli.mjs apply <slug>      # cut + conform + loudness; prints the edited script
```

If it prints `still in the edit`, look at those words.

## 3. Beats

`script <slug>` prints the edited transcript, one sentence per line, with times on the
edited timeline. Write `jobs/<slug>/beats.json`. Times are seconds on the edited timeline.
Land each graphic on the words that say it.

```json
{
  "hook": { "text": "Nervous about **driving**?", "kicker": "Newdryve", "end": 3.6 },
  "music": { "file": "/abs/path/track.mp3", "volume": 0.12, "start": 0 },
  "captions": { "emphasis": ["Newdryve"], "replace": [{ "from": "New Drive", "to": "Newdryve" }] },
  "beats": [
    { "type": "stat", "start": 9.9, "end": 14.0, "kicker": "UK study", "value": 1, "prefix": "", "suffix": "st", "label": "Nervous drivers spot hazards **faster**." },
    { "type": "bars", "start": 60.6, "end": 68.0, "kicker": "Time to pass", "title": "Provisional to **pass**.", "bars": [{ "label": "Average learner", "value": 47, "display": "47 hrs" }, { "label": "Matched instructor", "value": 30, "display": "30 hrs", "highlight": true, "at": 64.0 }] },
    { "type": "list", "start": 39.4, "end": 49.5, "kicker": "You pick", "title": "Matched to **you**.", "items": [{ "text": "Automatic", "at": 39.6 }] },
    { "type": "phone", "start": 26.3, "end": 33.8, "screen": "discover", "highlight": "first-instructor", "highlightAt": 30, "title": "Instructors that **get it**.", "sub": "…", "zoom": { "y": 0.4, "scale": 1.5, "at": 31 } },
    { "type": "quote", "start": 85.6, "end": 88.4, "kicker": "Our philosophy", "text": "Nervous is **normal**." },
    { "type": "keyword", "start": 41.0, "end": 42.4, "text": "Done." },
    { "type": "punch", "start": 20.0, "end": 23.0, "scale": 1.15 },
    { "type": "cta", "start": 93.6, "end": 98.4, "line": "Find your **instructor**.", "sub": "Link in bio", "button": "Get Newdryve" }
  ]
}
```

- **Stage beats** (`stat`, `bars`, `list`, `phone`, `quote`, `cta`): the speaker shrinks
  into a bubble and the graphic takes the frame. They must not overlap. Beats less than
  0.7 s apart share one bubble.
- **Overlays** (`keyword`, `hook`): drawn over the footage.
- **Face**: `apply` tracks the face (Apple Vision, `faces.json`); bubbles and punch-ins
  centre on it per beat. Only set `"face": {"x","y","r","fixed": true}` to override a bad track.
- **Screens**: pick from `brands/<brand>/screens.json` by what is being said. They are the
  app's current design drawings, rendered by `brand-sync`. `regions` are named highlights in
  CSS px of the 390-wide drawing; add one by measuring the PNG (divide by 3). A phone shows the
  top 844 px, and `"scroll": <px>` moves down. Show the real product; never draw a fake UI.
- **Brand rules** (the app's `DESIGN.md`): `**phrase**` is the one mint highlight per graphic;
  headings have no full stop; sentence case; no exclamation marks or emoji.
- **Text**: `**word**` is the one accent word. Headlines end with the brand's pink full
  stop or question mark automatically. Keep lines short: vertical takes about 5 words
  a line.
- **Density**: one stage beat per 6–10 s, with the face on screen in between. Don't
  cover the first 2 s or the last line with anything but the hook and the CTA.
  Leave a "Done." rhythm to keyword pills.
- Punch-ins are automatic on jump cuts (`"autoPunch": false` turns them off). Add
  `punch` beats for emphasis.

## 4. Build, look, render

```bash
node pipeline/cli.mjs build <slug>               # writes jobs/<slug>/project, runs check
node pipeline/cli.mjs hf <slug> snapshot --at 1,10,30 # PNGs under project/.hyperframes/artifacts/snapshots
node pipeline/cli.mjs hf <slug> preview --background # live preview for the person
node pipeline/cli.mjs render <slug> --quality delivery
```

Fix every `check` error. Snapshot the middle of every beat and look at it: text
inside the frame, the face not under a card, captions readable. Render after the
person approves the preview, or when they asked for the file. Then check the MP4 with
`ffprobe` and a few frames, and say the audio levels were measured, not heard.

## Rules

- Never commit `jobs/`: it holds the person's footage.
- Report what was cut. List the restarts and false starts you removed, so the person can
  restore one.
