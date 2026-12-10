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

`brands/<name>/` holds a brand's fonts, logo and catalogue of real product screens
(`screens.json`: what each screen shows and named regions to highlight). Choose one
with `CP_BRAND=<name>`. Newdryve is the default. The fonts are Instrument Sans and
Instrument Serif, under the SIL Open Font License (see `brands/newdryve/fonts/`).

## Known problems

See [`docs/MISTAKES.md`](docs/MISTAKES.md) and the issues.
