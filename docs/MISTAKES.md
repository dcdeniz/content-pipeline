# Mistakes log

Problems found while building the pipeline and running it on the first real take
(`IMG_1560.MOV`: iPhone, 4K HDR (HLG), portrait, 185 s, one speaker). Each entry
says what happened, why, and whether it is fixed. Open entries are GitHub issues.

## 1. The transcriber dropped whole spoken phrases (fixed)

Parakeet returned no words for two lines that were clearly spoken: "Even the car."
(~107.5 s) and "You'll be somewhere quiet on a back road at your pace." (~143 s).
The cutter treats any stretch without words as silence, so both lines would have
been cut from the video without anyone noticing.

Found by comparing ffmpeg `silencedetect` speech regions against the transcript and
re-transcribing the empty regions with whisper.cpp.

Fix: `lib/gapfill.mjs` runs Whisper on every audible region of 0.45 s or more that has no
words, and merges the result. The region parsing, empty-region search, Whisper word
filtering and merge are unit-tested (`test/gapfill.test.mjs`). The tests found that a
file ending in silence produced a bogus audible region to the end; fixed.

## 2. Word timestamps swallow pauses, so breath gaps were not cut (fixed, needs tuning)

Parakeet stretches the word before a long pause across the whole silence: "is." was
timed 25.1–30.2 s but spoken at 30.2 s; "learner," lasted 3.6 s. Because the
cutter tightens only gaps *between* words, these pauses were invisible to it. The
first edit came out at 154 s when about 100 s was speech.

Fix: `snapToAudio` trims silence of more than 0.3 s from word edges, keeping a 60 ms margin.
Unit-tested in `test/gapfill.test.mjs`.

## 3. Over-eager snapping squeezed quiet words (fixed)

The first snapping version moved any word that fell under the −38 dB noise gate. Quiet
words ("Do you need…") were squeezed into 0.1 s slivers, and their soft onsets would
have been clipped. Now only long silences are trimmed.

The −38 dB gate was a constant. Fixed (#11): `lib/noise.mjs` measures per-50 ms peak
levels (the measure `silencedetect` compares with its threshold), takes the 10th
percentile as the noise floor and the 95th as speech, and sets the gate 6 dB above the
floor, at least 25 dB below speech, within −60…−25 dB. Gap-fill and snapping both use
it, and `job.json` → `audioGate` records it. `--gate <dB>` on `ingest`/`transcribe`
forces a value. On a synthetic take with pink room noise, the fixed −38 dB gate found no
pause in a 1.5 s silence; the measured −43.6 dB gate found it.

## 4. Re-transcribing the cut video lost words again (fixed)

`apply` originally re-ran ASR on the edited video to time the captions. Parakeet
dropped "The goal will always be to ensure that you, the learner," the second time.
The captions and the cut list also no longer agreed.

Fix: caption words are now the kept source words mapped through the cut ranges. There is no second ASR pass.
The mapping is `mapWords` in `lib/cuts.mjs`, unit-tested in `test/cuts.test.mjs`.

## 5. Manual cuts were stored as word indexes and hit the wrong words (fixed)

Manual cuts were `{from, to}` word indexes. When the transcript was regenerated with
a different gap-fill model, the indexes shifted and the cuts removed the wrong
words ("Our philosophy is ~~that nervous~~ is normal", "around you ~~in your work?
Done. Do~~ you need"). It shipped a broken edit with no warning.

Fix: manual cuts are anchored by `text` + `at` (time) and re-found after every
transcription. "Everyone's up." then became just "Everyone's" with the new model, so
the exact anchor failed and the false start stayed in with only a warning.

Fixed (#1): `lib/anchor.mjs` matches on normalised tokens with a token edit distance
(one word more or less at either end, respellings), preferring the match closest to
`at`. A fuzzy match is logged with the matched text next to the stored text and saved
as `matchedText`. A cut with no match moves to `cuts.json` → `dropped`, and `apply`
stops with a non-zero exit until it is fixed or `--allow-dropped-cuts` is passed.
Unit-tested in `test/anchor.test.mjs`.

## 6. Transcription was not reproducible (fixed)

The gap-fill model is whichever Whisper file is found first. A better model
(small.en) finished downloading mid-session, and the next run produced different
words, different indexes and different cuts. The model used was not recorded in the job.

Fixed (#2): `job.json` → `asr` records the engine that ran, the Parakeet model id and
the Whisper model path and SHA-256 (`lib/models.mjs`). `transcribe <slug>` reuses them;
`--model <id>` (Parakeet) and `--whisper-model <path>` override them with a warning. A
recorded Whisper file that is missing or whose hash changed stops the run; a changed
engine (for example a fallback to Whisper) is reported.

## 7. Whisper sound annotations entered the transcript (fixed)

Gap-fill inserted "(door opens)" as two caption words. Annotations span several
one-word segments, so a per-token filter missed them. Now dropped by a bracket-depth
filter (`dropAnnotations`), unit-tested for `(door opens)`, `[MUSIC]` and `*laughs*`.

## 8. The purpose sentence was assumed, not checked (fixed)

The example purpose ("How much do instructors lose a year on cancellations?") was
used for a video about nervous learners and instructor matching. The pipeline stored
it, printed it and would have used it as the opening title. Nothing compared the
purpose with the transcript.

Fixed (#3): after transcription, the purpose is printed next to the opening sentences
with the share of its content words that are said (`lib/purpose.mjs`, plain keyword
overlap with light stemming). Under half prints a WARNING. `purpose <slug> "…"` updates
it and repeats the check. Unit-tested in `test/purpose.test.mjs`.

## 9. Brand words and misheard phrases reached the captions (fixed)

ASR writes the brand as "New Drive" and "dual carriageway" as "draw carriage way".
There was no brand lexicon or correction list for caption text.

Fixed (#4): `lib/captions.mjs` (`rulesFrom`, `applyReplacements`) applies the always-on
`brands/<name>/lexicon.json` and the per-video `beats.json` → `captions.replace`:
case-insensitive whole-word phrases, surrounding punctuation kept, multi-word matches
merged into one caption word from the first word's start to the last word's end.
Unit-tested in `test/captions.test.mjs`. `build` currently applies the same lexicon
(`replace` as a `[{ from, to }]` list) with its own `fixCaptionWords`; switching it to
`applyReplacements(words, rulesFrom(lexicon, captions.replace))` gets the tested version,
which also keeps leading punctuation and blocks matches across sentence breaks.

## 10. HDR iPhone footage needed a macOS-only workaround (fixed)

The installed ffmpeg has no `zscale`, so HLG/Dolby Vision cannot be tone-mapped in
ffmpeg. Ingest used macOS `avconvert` to make an SDR 1080p copy. Other platforms failed.

Fixed (#5): `lib/tonemap.mjs` reads `ffmpeg -filters` and tone-maps with ffmpeg
`zscale` (+ `tonemap=hable`) or `libplacebo` when present, falls back to `avconvert` on
macOS, and otherwise stops with a message saying what to install. If one method fails
the next is tried. The method used is recorded in `job.json` → `toneMap`. Checked on a
synthetic HLG clip (avconvert path) and with no tone-mapper on PATH (clear failure); the
zscale and libplacebo paths are unit-tested only, as this Mac's ffmpeg has neither.

## 11. Ingest copied the whole source file (fixed)

A 1.1 GB original is copied into the job folder, then a 250 MB SDR copy is made.
It should hard-link or reference the original.

Fixed (#6): `lib/source.mjs` hard-links the original into the job when it is on the
same volume, and otherwise stores its absolute path in `job.json` → `source` and reads
it in place (`sourceMode`: `link`, `reference` or `copy`). `--copy` still makes a copy.
A referenced original that has moved stops the run with a clear message.

## 12. The sentence view mixes up times (fixed)

`words` prints each sentence with the time it *ended*, and `script` printed sentence
starts that equal the previous sentence's end, so they read as contiguous. Both
make it harder to place beats and cuts precisely.

Fixed (#7): `words` and `script` share `lib/sentences.mjs`. Every line is printed as
`start–end` from its own first and last word, start first; `words` puts long pauses
(`‹1.3s›`) on their own line. A start can still equal the previous end when the ASR
timed the two words back to back with no pause.

## 13. Single-pass loudness normalisation (fixed)

`apply` uses one-pass `loudnorm`, which misses the −16 LUFS target on short or
dynamic takes. Two-pass (measure, then apply) is the documented method.

Fixed (#8): `apply` measures the cut first (`loudnorm … print_format=json`), then
conforms with the measured values and `linear=true` (`lib/loudness.mjs`), then measures
the output and logs it, warning when it is more than 0.5 LU off −16 LUFS or above
−1.5 dBTP. `edit.json` → `loudness` records target, measured input, output and mode.
loudnorm only stays linear when the gain fits under the true-peak ceiling; peaky speech
(including synthetic `say` speech: −20 LUFS at −1.4 dBTP) falls back to its dynamic mode
and landed at −16.5 LUFS. A modulated test tone stayed linear and landed at −16.0.

## 14. No automated tests (fixed)

The cut compiler, gap-fill merge, audio snapping, annotation filter, manual-cut anchoring
and word mapping had no tests. Every bug above was found by reading output by hand.

Fix: `npm test` runs `node --test test/*.test.mjs` (no dependencies), and the GitHub Actions
workflow `.github/workflows/test.yml` runs it on every push and pull request. The
tests are pure: no models or media needed.

## 15. Hard-wired machine paths (fixed)

The CLI assumes HyperFrames and media-use skills in `~/.claude/skills`, and the first
Whisper fallback pointed at a model inside an unrelated local folder (removed). There was no
setup check, so a missing piece failed deep in a run.

Fixed (#10): `node pipeline/cli.mjs doctor` checks Node, ffmpeg/ffprobe, HDR tone-mapping
(zscale, libplacebo or avconvert), parakeet-mlx, whisper-cli and its model, the media-use
scripts and sound effects, and the HyperFrames launcher, and prints an install line for
each missing one (`lib/doctor.mjs`, unit-tested with a fake probe). `ingest` runs the same
checks first and stops if anything it needs is missing; build-only, HDR-only and optional
tools are warnings. Paths are configurable: `ND_SKILLS`, `CP_HYPERFRAMES`, `CP_MEDIA_USE`,
`CP_WHISPER_CLI`, `ND_WHISPER_MODEL`.

## 16. Brand is hard-coded in the scene templates (open)

Colours and font family names for Newdryve are constants in `lib/scenes.mjs`. To
reuse the pipeline for another brand, these belong in `brands/<name>/brand.json`.

## 17. Two caption groups on screen at once (fixed)

At 99 s the outgoing group was still fading out when the next one faded in, so the two
lines stacked on top of each other. Groups are now laid out in order: one never opens
before the previous one has closed.

## 18. Empty speaker bubble on the last frame (fixed)

The take ends with the speaker reaching for the phone, so the bubble on the end card
showed only wall. When the last stage beat runs to the end of the video, the bubble
now closes about a second before the end.

## 19. The highlight pointed at the wrong part of the screen (fixed)

"Doesn't click? Switch." highlighted the live-lesson card, not "Find an instructor".
The screen catalogue had no region for it. Added `learner-home` → `find-instructor`.
Choose highlights from what the line says.

## 20. The edit was built before anyone checked it (process)

The first render pass found 17–19 only because every beat was snapshotted and looked
at. Keep that step (`skill/SKILL.md` §4); `check` passing is not enough.

## 21. Silence and script-reading pauses survived the cut (fixed)

The first delivered edit still had about 25 s where the speaker wasn't talking: reading
the script, breathing, waiting. Two causes:
- The cut was driven by word timestamps, and ASR spans swallow pauses (#2).
- Silence was a fixed −38 dB gate. This room's noise floor is about −60 dB in the
  source, so breaths and rustles counted as "sound", and the stretched word spans hid
  the rest.

The rule from the person: when they stop talking, cut. No silence, no breaths, just
words. Fix: `lib/speech.mjs` cuts by the audio. It keeps only audible stretches (gate
set per take between the noise floor and the speech level) that carry a kept word, with
70 ms before and 100 ms after. Breaths and noises with no word are dropped. 185 s → 67 s.

## 22. The quiet-word fallback kept 4 s of silence (fixed)

A word with no speech region around it (a quiet word) was kept by every window above
noise floor + 6 dB inside its ASR span. Room noise flickers up to that level, so
"that." kept its whole stretched 4.4 s span. Now only the loudest contiguous burst
inside the span is kept, at floor + 10 dB.

## 23. Captions covered the speaker's face (fixed)

Portrait captions sat 672 px from the bottom (the top of every platform's safe band),
which landed on the chin. Moved down to 400 px from the bottom, onto the chest.
Faces come first; check snapshots against the face track.

## 24. The bubble wasn't centred on the face (fixed)

The bubble used one hand-estimated face position (x 0.48, y 0.48) for the whole video.
The real face centre was y 0.56, and the speaker drifted between x 0.33 and 0.61. Now
`apply` tracks the face with Apple Vision (`pipeline/face/facetrack.swift`, every 0.25 s),
and each bubble and punch-in centres on the median face position during that beat.

## 25. Caption words dropped after the speech cut (fixed)

With pauses cut tight, words ASR had timed into the pause next to their real audio
("fits you.", "pick that.", "New drive") mapped to nothing and vanished from the
captions. `mapWords` now snaps such a word to the nearest kept edge within 0.6 s.

## 26. The video used the app's old UI and brand (fixed)

Every graphic followed the pre-redesign brand: Instrument Serif headings, pink text
accents and buttons, near-black ink, cream background, the old gradient logo, and phone
screens from the August store screenshots. The app was redesigned on 28–29 Nov 2026.
The redesign uses Bricolage Grotesque headings, forest ink `#0A3B2C`, mint `#A5F0BC` as
the key accent, pink only as tints or a dot, and paper `#FBFAF6`. Serif and italic type
are explicitly banned.

Why:
- `store/screenshots/` was used as the source of "real" screens. Those are store
  submission images from 23 Aug 2026 and were never updated.
- The brand was copied from a local Newdryve checkout on a feature branch from 28 Oct,
  799 commits behind `staging`. Nobody fetched it or checked its age. The current scheme
  is `DESIGN.md`, `src/native/v2/theme2.js` and `design/redesign-2026/screens/` on `staging`.

Fix:
- `brand-sync --repo <app repo>` builds `brands/<name>/` from the app's remote ref
  (`origin/staging`) via `git archive`, never from a working tree:
  - fonts from the exact npm packages the app pins;
  - the palette parsed from `theme2.js`;
  - the icon;
  - app screens rendered from `design/redesign-2026` at 3× with headless Chrome.
- `brand.json` records the remote, ref, commit and design commit.
- `build` refuses to run when the app has newer design changes than the synced brand
  (`--allow-stale-brand` overrides).
- Scenes follow `DESIGN.md`:
  - flat paper, forest ink, a mint highlight for the one key phrase;
  - Bricolage headings without a full stop, sentence-case labels;
  - solid forest caption pills, the real wordmark;
  - no gradients, shadows, glows, translucency, serif or uppercase.
- `test/brand.test.mjs` fails the build of any scene that uses a banned style.

## 27. Other stale checkouts on the machine (audited)

After #26, every Newdryve-related checkout under `~/Documents/GitHub` was checked on 10 Dec 2026:
- The main Newdryve clone was on a 28 Oct feature branch, 799 commits behind; now on
  `staging`. Its local `.mcp.json` edit is stashed.
- `Newdryve-landing` (newdryve.com) was on a 20 Oct feature branch, 95 behind; now on `main`.
- `newdryve-v2-proposition` was 13 commits behind; fast-forwarded.
- `newdryve-skits` (someone else's Remotion repo, uncommitted work) and
  `newdryve-rebuild/app` (no remote) were left alone. Never use either as a brand source.
- About 100 `nd-wt/*` worktrees belong to other agents' feature work and were left alone.

The pipeline no longer reads brand material from any working tree, so a stale checkout
can't reach a video again. `brand-sync` reads the remote ref, and `build` checks it.

## 28. A layout fix for one card broke text wrapping everywhere (fixed)

The end card's content was taller than its box, so flexbox squashed its button. The first fix
was a global "children never shrink" rule. In row-flex scenes (the quote), that stopped the
text from wrapping, and "Nervous drivers spot hazards faster" ran off the frame in a render.
The earlier snapshots were taken before the rule existed. The rule is now scoped to the end
card's own children.

Lesson: after any style change, snapshot every scene type again, not just the one you fixed.

## 29. Render verification read loudness from the wrong stream (fixed)

The first MCP `cp_render` rejected a good render: "loudness NaN LUFS". ffmpeg writes its
`ebur128` and `silencedetect` results to stderr, but the helper read only stdout on success.
An end-to-end run through the MCP protocol caught it before release. The helper now reads both
streams, and an unreadable measurement is reported as one instead of as a bad value.
