# content-pipeline

AI video editing pipeline for Newdryve's content. Repurposeable for anything: put
in a video and the title, and it gets to work.

A raw talking-head take goes in. Out comes an edit with the stutters, false
starts, filler words and breath gaps removed. It has captions timed to each word,
and animated graphics and real app screens placed on what is being said.

It is built for an AI coding agent (Claude Code) to drive. The agent does the
judgement calls: which restarts to cut, and which graphic goes where. The scripts do
everything that has to be exact.

## How it works

1. **Ingest.** Hard-links the take into the job (or references it in place when it is
   on another volume; `--copy` copies it). iPhone HDR is tone-mapped to SDR. Transcribes
   with word timestamps (Parakeet, local). Any audible stretch the transcriber
   missed is re-transcribed with Whisper. Word edges are snapped to the audio, so
   pauses are visible.
2. **Cuts.** Detects fillers (um, uh, erm), repeated words and phrases, and cut-off words.
   The agent reads the transcript and adds restarts and flubbed takes, anchored
   by text.
3. **Apply.** Frame-accurate cuts with 30 ms audio fades at every splice. Every gap is
   tightened to about 0.14 s in a sentence and 0.28 s between sentences. Conformed
   to 1080×1920 or 1920×1080 at 30 fps, and loudness set to −16 LUFS / −1.5 dBTP in two
   passes (measure, then apply); the measured result is logged.
4. **Beats.** The agent reads the edited script with times and writes `beats.json`:
   stats, bar charts, lists, quotes, app screens with highlighted regions, keyword pills,
   punch-ins and an end card.
5. **Build.** Generates a [HyperFrames](https://hyperframes.heygen.com) project.
   - The speaker shrinks into a bubble while a graphic takes the stage.
   - Jump cuts get alternating punch-ins.
   - Captions are word-by-word.
   - Sound effects land on the visible actions, with optional music under the voice.
6. **Render.** Writes an MP4.

## Use

```bash
node pipeline/cli.mjs doctor            # check the tools below; prints install lines
node pipeline/cli.mjs ingest take.mov --purpose "Nervous about driving? Here's why that's fine."
node pipeline/cli.mjs words <slug>      # review cuts; edit jobs/<slug>/cuts.json
node pipeline/cli.mjs apply <slug>
node pipeline/cli.mjs script <slug>     # write jobs/<slug>/beats.json from this
node pipeline/cli.mjs build <slug>
node pipeline/cli.mjs hf <slug> snapshot --review
node pipeline/cli.mjs render <slug> --quality delivery
```

The full agent procedure and the `beats.json` format are in
[`skill/SKILL.md`](skill/SKILL.md). Link it into Claude Code to use it as a skill:

```bash
ln -s "$PWD/skill" ~/.claude/skills/content-pipeline
```

## Requirements

- macOS on Apple Silicon (for Parakeet MLX), Node 20+, ffmpeg.
- HDR (HLG/PQ) footage is tone-mapped with ffmpeg `zscale` or `libplacebo` when your
  ffmpeg has them, otherwise with macOS `avconvert`.
- Parakeet: `uv venv --python 3.12 ~/.venvs/parakeet && VIRTUAL_ENV=~/.venvs/parakeet uv pip install parakeet-mlx`
- whisper.cpp (`brew install whisper-cpp`) and a model at `~/.cache/nd-video/ggml-small.en.bin`
  (or set `ND_WHISPER_MODEL`).
- The HyperFrames and media-use agent skills in `~/.claude/skills` (`npx hyperframes skills update`).
- Other locations: `ND_SKILLS` (folder holding both skills), `CP_HYPERFRAMES` (path to
  HyperFrames' `plugin-cli.mjs`), `CP_MEDIA_USE` (media-use `scripts` folder),
  `CP_WHISPER_CLI` (whisper-cli binary). `doctor` shows what was found.

## Tests

`npm test` runs the unit tests (`node --test`, no dependencies, no models or media).

## Brands

`brands/<name>/` is generated, not hand-made. Build it from the product's own design source:

```bash
node pipeline/cli.mjs brand-sync --repo ~/path/to/Newdryve            # reads origin/staging
node pipeline/cli.mjs brand-sync --screens learner-home,learner-discover   # change the screen set
```

`brand-sync` reads the app repo's remote ref with `git archive`, never the working tree, so a
stale checkout can't leak an old look into a video. It writes:

- `brand.json`: the source remote, ref, commit and design commit; the palette parsed from
  `theme2.js`; font families; the wordmark.
- `fonts/`: Bricolage Grotesque and Instrument Sans, from the exact npm packages the app pins
  (SIL Open Font License).
- `screens/` and `screens.json`: real app screens rendered at 3× from the design drawings
  (`design/redesign-2026`). `screens.json` holds a description of each and named highlight
  regions, in CSS px of the 390-wide drawing.
- `icon.svg`.

The rendered `screens/` and `local.json` (the app repo's path and remote) stay out of git:
the app's design source may be private. On a new machine, run `brand-sync` once.

`build` refuses to run when the app has design changes newer than the synced brand
(`--allow-stale-brand` to override). Scenes follow the brand's `DESIGN.md`: flat paper, forest
ink, mint for the one key thing, Bricolage headings, no gradients, shadows or translucency.
Choose a brand with `CP_BRAND=<name>`; Newdryve is the default.

## Known problems

See [`docs/MISTAKES.md`](docs/MISTAKES.md) and the issues.
