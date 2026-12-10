# content-pipeline

AI video editing pipeline for Newdryve's content. Repurposeable for anything: put
in a video and the title, and it gets to work.

A raw talking-head take goes in. Out comes an edit with the stutters, false
starts, filler words and breath gaps removed. It has captions timed to each word,
and animated graphics and real app screens placed on what is being said.

It is built for an AI coding agent (Claude Code) to drive. The agent does the
judgement calls: which restarts to cut, and which graphic goes where. The scripts do
everything that has to be exact.

## Install (Claude Code plugin)

```bash
claude plugin marketplace add dcdeniz/content-pipeline
claude plugin install content-pipeline@content-pipeline
```

Or in one step: `/plugin install content-pipeline --marketplace dcdeniz/content-pipeline`.
Start a new session (or `/reload-plugins`), then ask Claude to edit a video:

> Edit ~/Downloads/take.mov. Purpose: "How much do instructors lose a year on cancellations?"
> Use ~/Downloads/track.mp3 as music.

The plugin brings two things:

- **An MCP server** (`mcp/server.mjs`, no npm dependencies). It exposes the pipeline as
  `cp_*` tools and enforces the same seven steps for every video.
- **The `content-pipeline` skill** (`skills/content-pipeline/SKILL.md`). It holds the
  editing rules: what to cut, how to place graphics, what to check.

Jobs and brands are kept in `~/.content-pipeline`. Change the location with the plugin's
`data_dir` option (`/plugin` → content-pipeline → Configure) or `CP_HOME`.

Update: `claude plugin marketplace update content-pipeline && claude plugin update content-pipeline@content-pipeline`.
To develop from a clone: `claude plugin marketplace add /path/to/content-pipeline` reads the folder
in place, and `claude --plugin-dir /path/to/content-pipeline` loads it for one session.

## The seven steps

Every video goes through the same steps in the same order. A tool called early refuses and
names the missing step. Redoing a step clears the ones after it (a new cut means the
graphics must be planned again). Every result ends with the next step, and `cp_status`
shows the checklist.

| # | Tool | What happens |
|---|---|---|
| 1 | `cp_start` | Links the take, tone-maps iPhone HDR, and transcribes word by word (Parakeet; Whisper fills any phrase it missed). It detects fillers, repeats and cut-off words, and checks the purpose against what is said. |
| 2 | `cp_transcript` → `cp_confirm_cuts` | The agent reads every line and adds restarts, flubbed takes and false starts, anchored by their words. |
| 3 | `cp_apply` | Keeps only the stretches where someone is talking: no silence, breaths or script-reading pauses. Frame-accurate cuts with 30 ms fades, 1080×1920 or 1920×1080 at 30 fps, two-pass −16 LUFS, and face tracking (Apple Vision). |
| 4 | `cp_script`, `cp_screens` → `cp_set_beats` | The agent plans the graphics on the words that say them: hook, stats, bars, lists, quotes, real app screens with highlights, keyword pills, punch-ins, end card. The plan is validated. |
| 5 | `cp_build` | Builds a [HyperFrames](https://hyperframes.heygen.com) project. The speaker shrinks into a face-tracked bubble while a graphic takes the stage; captions follow each word; music and sound effects are added. Every check must pass. |
| 6 | `cp_review` → `cp_approve` | Returns frames from the middle of every beat as images. Approval is only accepted for the build that was reviewed. |
| 7 | `cp_render` | Renders, then verifies: length, loudness (−17 to −15 LUFS), and no pause over 0.7 s. |

Other tools: `cp_jobs`, `cp_status`, `cp_setup_check` (what's missing on this machine),
`cp_brand_status`, `cp_brand_sync`, `cp_brand_create`, `cp_screens`.

## Command line

The same engine runs without Claude: `node pipeline/cli.mjs <command>`. Commands: `doctor`,
`ingest`, `transcribe`, `purpose`, `cuts`, `words`, `apply`, `script`, `build`, `render`, `hf`,
`brand-sync`, `brand-check`. The command line doesn't enforce the step order; the MCP server does.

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

A brand is the look a video uses: palette, fonts, wordmark and real product screens. It lives in
`~/.content-pipeline/brands/<name>/`. Make one in either of two ways:

- **Any product**: `cp_brand_create`, with colours, font files, a wordmark and screenshots.
- **From the product's design source** (Newdryve's layout):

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
