#!/usr/bin/env node
// Newdryve video pipeline: raw talking-head take -> cut, captioned, animated edit.
//
//   node pipeline/cli.mjs doctor              check ffmpeg, ASR, HyperFrames and media-use; print install lines
//   node pipeline/cli.mjs ingest <file> --purpose "<one sentence>" [--slug name] [--copy]
//   node pipeline/cli.mjs transcribe <slug> [--model id] [--whisper-model path] [--gate dB]
//                                            re-run transcription (+ whisper gap-fill) and cuts, with the job's recorded models
//   node pipeline/cli.mjs purpose <slug> ["…"]  set the purpose; compare it with the transcript
//   node pipeline/cli.mjs cuts <slug>        re-run stutter/filler detection (keeps manual edits)
//   node pipeline/cli.mjs words <slug>       indexed raw transcript, for reviewing cuts
//   node pipeline/cli.mjs apply <slug> [--allow-dropped-cuts]   cut, conform, loudness, map caption words
//   node pipeline/cli.mjs script <slug>      edited transcript by sentence with times, for beats
//   node pipeline/cli.mjs build <slug>       beats.json -> HyperFrames project, then check
//   node pipeline/cli.mjs hf <slug> <hyperframes args...>   run any HyperFrames command in the project
//   node pipeline/cli.mjs render <slug> [--quality draft|looks|delivery]

import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS, bare, detect, keptRanges, mapTime, mapWords, removedSet, round, splicePoints, splitGluedStutters } from "./lib/cuts.mjs";
import { reanchorAll } from "./lib/anchor.mjs";
import { purposeCheck } from "./lib/purpose.mjs";
import { lines, span } from "./lib/sentences.mjs";
import { describeSource, placeSource, sourcePath } from "./lib/source.mjs";
import { NO_TONEMAP_HELP, isHDR, toneMapCommand, toneMapPlan } from "./lib/tonemap.mjs";
import { evaluate, failing, format as formatDoctor, systemProbe } from "./lib/doctor.mjs";
import { fillGaps, silences, snapToAudio, whisperModel } from "./lib/gapfill.mjs";
import { chooseModels, compareModels, sha256File } from "./lib/models.mjs";
import { TARGET as LOUDNESS, applyFilter as loudnormApply, describe as describeLoudness, measureFilter, onTarget, parseLoudnorm } from "./lib/loudness.mjs";
import { measureGate } from "./lib/noise.mjs";
import { designHead, syncBrand } from "./lib/brandsync.mjs";
import { envelope, gateFor, speechKeptRanges, speechRegions } from "./lib/speech.mjs";
import { C, OVERLAY_TYPES, STAGE_TYPES, captionGroups, captionsScene, layout, scenes, useBrand } from "./lib/scenes.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
// User data lives outside the install (plugin updates replace the install folder):
// CP_HOME (default ~/.content-pipeline) holds jobs/ and brands/. A brand shipped in the
// repo's brands/<name>/ is copied there the first time it is used.
const CP_HOME = process.env.CP_HOME ?? join(homedir(), ".content-pipeline");
const JOBS = process.env.CP_JOBS ?? join(CP_HOME, "jobs");
const brandName = (name) => name ?? flags.brand ?? process.env.CP_BRAND ?? "newdryve";
const brandDir = (name) => {
  const n = brandName(name);
  const home = join(CP_HOME, "brands", n);
  const shipped = join(ROOT, "brands", n);
  if (!existsSync(home) && existsSync(shipped)) cpSync(shipped, home, { recursive: true });
  return home;
};
// Tool locations: ND_SKILLS (folder holding the hyperframes and media-use skills), or each one
// directly with CP_HYPERFRAMES (plugin-cli.mjs) and CP_MEDIA_USE (media-use scripts folder).
const SKILLS = process.env.ND_SKILLS ?? join(homedir(), ".claude", "skills");
const HF = process.env.CP_HYPERFRAMES ?? join(SKILLS, "hyperframes", "scripts", "plugin-cli.mjs");
const MU = process.env.CP_MEDIA_USE ?? join(SKILLS, "media-use", "scripts");
const SFX = join(MU, "..", "audio", "assets", "sfx");

const [cmd, ...rest] = process.argv.slice(2);
const flags = {};
const pos = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith("--") && cmd !== "hf") {
    const k = rest[i].slice(2);
    flags[k] = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : true;
  } else pos.push(rest[i]);
}

const jobDir = (slug) => {
  const d = join(JOBS, slug);
  if (!existsSync(join(d, "job.json"))) die(`no job "${slug}" in ${JOBS}`);
  return d;
};
const sys = systemProbe();

// Run ffmpeg and return its log (stderr); stop with the log's tail on failure.
function ffmpegLog(args) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) die(`ffmpeg failed:\n${String(r.stderr ?? r.error?.message).trim().split("\n").slice(-8).join("\n")}`);
  return r.stderr;
}
// Integrated loudness, true peak and range of a file's audio (loudnorm measurement pass).
const loudness = (file, pre = "") => parseLoudnorm(ffmpegLog(["-i", file, "-map", "0:a:0", "-af", `${pre}${measureFilter()}`, "-f", "null", "-"]));

// The job's working video. A referenced original (sourceMode "reference") must still be where it was.
function jobSource(d, job) {
  const p = sourcePath(d, job);
  if (!existsSync(p)) die(`source video missing: ${p}${job.sourceMode === "reference" ? " (it was referenced, not copied: put it back, or re-ingest with --copy)" : ""}`);
  return p;
}
const readJSON = (p) => JSON.parse(readFileSync(p, "utf8"));
const writeJSON = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
function die(msg) { console.error(`error: ${msg}`); process.exit(1); }
const run = (bin, args, opts = {}) => execFileSync(bin, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, ...opts }).toString();

function probe(file) {
  const j = JSON.parse(run("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file]));
  const v = j.streams.find((s) => s.codec_type === "video");
  const a = j.streams.find((s) => s.codec_type === "audio");
  let rot = 0;
  for (const sd of v?.side_data_list ?? []) if (sd.rotation != null) rot = Number(sd.rotation);
  if (v?.tags?.rotate) rot = Number(v.tags.rotate);
  const swap = Math.abs(rot) % 180 === 90;
  const [n, d] = String(v?.avg_frame_rate ?? "30/1").split("/").map(Number);
  return {
    duration: Number(j.format.duration),
    width: v ? (swap ? v.height : v.width) : 0,
    height: v ? (swap ? v.width : v.height) : 0,
    fps: d ? n / d : 30,
    transfer: v?.color_transfer ?? null,
    hasAudio: !!a,
  };
}

const flagStr = (k) => (typeof flags[k] === "string" ? flags[k] : undefined);

// recorded: the job's asr block from an earlier run (models are reused unless a flag overrides).
function transcribe(input, out, recorded) {
  const pick = chooseModels({ recorded, model: flagStr("model"), whisperModel: flagStr("whisper-model"), discoveredWhisper: whisperModel() });
  const whisper = { path: pick.whisperPath, sha256: sha256File(pick.whisperPath) };
  const pre = compareModels(recorded, { parakeetModel: pick.parakeetModel, whisperModel: whisper });
  if (pre.errors.length) die(`${pre.errors.join("; ")}.\n  Restore it, or pass --whisper-model <path> to re-transcribe with another model (words, and so cuts, may change).`);
  console.error(`  models: parakeet ${pick.parakeetModel} (${pick.source.parakeet}), whisper ${whisper.path ?? "none"} (${pick.source.whisper})`);
  // Silence gate for gap-fill and snapping: measured from the recording unless --gate is given.
  const gate = flags.gate != null && flags.gate !== true ? { gate: Number(flags.gate), forced: true } : measureGate(input);
  if (!Number.isFinite(gate.gate)) die(`--gate needs a number in dB, e.g. --gate -40`);
  console.error(gate.forced ? `  silence gate ${gate.gate} dB (--gate)` : gate.fallback ? `  silence gate ${gate.gate} dB (default; could not measure: ${gate.fallback})` : `  noise floor ${gate.noiseFloor} dB, speech ${gate.speechLevel} dB -> silence gate ${gate.gate} dB`);
  const res = run("node", [join(MU, "transcribe.mjs"), "--input", input, "--out", out, "--engine", "auto", "--model", pick.parakeetModel, "--json"], { stdio: ["ignore", "pipe", "inherit"] });
  let engine = null;
  try { engine = JSON.parse(res.trim().split("\n").at(-1)).engine ?? null; } catch { /* older transcribe.mjs: engine unknown */ }
  const asr = { engine, parakeetModel: pick.parakeetModel, whisperModel: whisper };
  for (const w of compareModels(recorded, asr).warnings) console.error(`  WARNING: ${w}`);
  const t = readJSON(out);
  const words = splitGluedStutters(t.words ?? t);
  const { words: all, filled, missing } = fillGaps(input, words, { model: whisper.path, noise: gate.gate, log: (m) => console.error(m) });
  for (const f of filled) console.error(`  gap-fill (whisper) ${f.start.toFixed(1)}s: "${f.text}"`);
  if (missing?.length) console.error(`  WARNING: ${missing.length} speech regions have no words: ${missing.map(([a, b]) => `${a.toFixed(1)}-${b.toFixed(1)}`).join(", ")}`);
  const snapped = snapToAudio(all, silences(input, { noise: gate.gate }));
  console.error(`  snapped ${snapped.filter((w) => w.snapped).length} word edges to the audio`);
  return { words: snapped, gate, asr };
}

// Face track via Apple Vision (pipeline/face/facetrack.swift), compiled once into ~/.cache.
function trackFaces(video) {
  const bin = join(homedir(), ".cache", "content-pipeline", "facetrack");
  const src = join(HERE, "face", "facetrack.swift");
  try {
    if (!existsSync(bin)) {
      mkdirSync(dirname(bin), { recursive: true });
      run("xcrun", ["swiftc", "-O", src, "-o", bin]);
    }
    return JSON.parse(run(bin, [video, "0.25"]));
  } catch (e) {
    console.error(`face track skipped: ${String(e.message).split("\n")[0]}`);
    return null;
  }
}

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "video";
}

// ───────────────────────────── doctor ─────────────────────────────
const setupChecks = () => evaluate(sys, { platform: process.platform, nodeVersion: process.version, home: homedir(), env: process.env, whisperModel: whisperModel(), mediaUse: MU, sfx: SFX, hyperframes: HF });

function doctor() {
  const results = setupChecks();
  console.log(formatDoctor(results));
  const bad = failing(results, ["ingest"]);
  console.log(bad.length ? `\n${bad.length} missing: ingest will not run.` : `\nready${results.some((r) => !r.ok) ? " (see warnings)" : ""}.`);
  process.exit(bad.length ? 1 : 0);
}

// ───────────────────────────── ingest ─────────────────────────────
function ingest() {
  const src = pos[0];
  if (!src || !existsSync(src)) die("ingest needs an existing video file");
  if (!flags.purpose) die('ingest needs --purpose "<what the video is for>"');
  // Setup check first, so a missing tool fails here rather than deep in the run.
  const checks = setupChecks();
  const bad = failing(checks, ["ingest"]);
  if (bad.length) die(`setup incomplete:\n${formatDoctor(bad)}\n(full report: node pipeline/cli.mjs doctor)`);
  for (const r of checks.filter((x) => !x.ok)) console.error(`setup warning: ${r.id}: ${r.detail}${r.install ? ` (install: ${r.install})` : ""}`);
  const date = new Date().toISOString().slice(0, 10);
  const slug = flags.slug ?? `${date}-${slugify(flags.purpose)}`;
  const d = join(JOBS, slug);
  mkdirSync(d, { recursive: true });
  const placed = placeSource(src, d, { copy: !!flags.copy });
  console.error(`source: ${describeSource(placed)}`);
  const source = sourcePath(d, placed);
  const p = probe(source);
  if (!p.hasAudio) die("the video has no audio track");
  let working = source, toneMap = null;
  if (isHDR(p.transfer)) {
    // iPhone HDR (HLG / Dolby Vision) or PQ: tone-map to SDR. ffmpeg zscale or libplacebo when
    // this ffmpeg has them, else AVFoundation's avconvert on macOS.
    working = join(d, "source.sdr.mov");
    const plan = toneMapPlan({ filters: sys.filters(), avconvert: sys.onPath("avconvert") });
    if (!plan.length) die(`HDR source (${p.transfer}). ${NO_TONEMAP_HELP}`);
    for (const step of plan) {
      console.error(`HDR source (${p.transfer}): tone-mapping to SDR with ${step.method}…`);
      const [bin, args] = toneMapCommand(step, source, working);
      try { run(bin, args); toneMap = step.method; break; } catch (e) {
        console.error(`  ${step.method} failed: ${String(e.stderr ?? e.message).trim().split("\n").at(-1)}`);
      }
    }
    if (!toneMap) die(`tone-mapping failed (tried ${plan.map((x) => x.method).join(", ")}). ${NO_TONEMAP_HELP}`);
  }
  writeJSON(join(d, "job.json"), { slug, purpose: flags.purpose, original: resolve(src), source: working === source ? placed.source : basename(working), sourceMode: placed.mode, ...(toneMap ? { toneMap } : {}), probe: p, created: new Date().toISOString() });
  console.log(`job: ${slug}  (${p.width}x${p.height} ${p.fps.toFixed(2)}fps ${p.duration.toFixed(1)}s)`);
  transcribeJob(slug);
}

function transcribeJob(slug = pos[0]) {
  const d = jobDir(slug);
  const job = readJSON(join(d, "job.json"));
  console.error("transcribing…");
  const { words, gate, asr } = transcribe(jobSource(d, job), join(d, "transcript.raw.parakeet.json"), job.asr);
  writeJSON(join(d, "transcript.raw.json"), { words });
  writeJSON(join(d, "job.json"), { ...readJSON(join(d, "job.json")), asr, audioGate: gate });
  console.log(`${words.length} words`);
  cuts(slug);
  purposeReport(slug);
}

// ───────────────────────────── purpose ─────────────────────────────
// purpose <slug> ["new sentence"]: set the purpose, then compare it with what is said.
function purpose(slug = pos[0]) {
  const d = jobDir(slug);
  if (pos[1] != null) {
    const job = readJSON(join(d, "job.json"));
    writeJSON(join(d, "job.json"), { ...job, purpose: pos.slice(1).join(" ") });
  }
  purposeReport(slug);
}

function purposeReport(slug) {
  const d = jobDir(slug);
  const job = readJSON(join(d, "job.json"));
  const { words } = readJSON(join(d, "transcript.raw.json"));
  const first = lines(words).slice(0, 3).map((l) => `  ${span(l)}  ${words.slice(l.from, l.to + 1).map((w) => w.text).join(" ")}`);
  const r = purposeCheck(job.purpose, words);
  console.log(`\npurpose: ${job.purpose}\nopening:\n${first.join("\n")}`);
  console.log(`purpose words said: ${r.found.length}/${r.content.length}${r.found.length ? ` (${r.found.join(", ")})` : ""}${r.missing.length ? `; not said: ${r.missing.join(", ")}` : ""}`);
  if (!r.ok) console.log(`WARNING: the purpose barely matches the transcript. Check it, then: node pipeline/cli.mjs purpose ${slug} "<what the video is really for>"`);
}

// ───────────────────────────── cuts ─────────────────────────────
function cuts(slug = pos[0]) {
  const d = jobDir(slug);
  const { words } = readJSON(join(d, "transcript.raw.json"));
  const file = join(d, "cuts.json");
  const prev = existsSync(file) ? readJSON(file) : {};
  const auto = detect(words);
  // Manual cuts are anchored by their text (+ time): re-transcription can shift indices.
  // Previously dropped cuts are tried again; they may match a newer transcript.
  const { manual, dropped, fuzzy } = reanchorAll(words, [...(prev.manual ?? []), ...(prev.dropped ?? [])]);
  for (const f of fuzzy) console.log(`  fuzzy match: manual cut "${f.text}" matched "${f.matchedText}" at ${f.at.toFixed(2)}s`);
  for (const m of dropped) console.log(`  WARNING: manual cut "${m.text ?? `${m.from}-${m.to}`}" no longer matches the transcript; moved to "dropped" (apply will stop)`);
  const decisions = {
    settings: { ...DEFAULTS, ...(prev.settings ?? {}) },
    auto,
    manual,
    dropped,
    restore: prev.restore ?? [],
    _help: "auto: detected spans (auto:false = suggestion, set enabled:true to cut). manual: [{text,at,reason}] cuts anchored by their words and start time (restarts, flubbed takes); from/to are refreshed on every run and matchedText is set when the match was fuzzy. dropped: manual cuts that no longer match the transcript; apply stops until they are fixed or removed (or --allow-dropped-cuts). restore: word indices to keep.",
  };
  writeJSON(file, decisions);
  const removed = removedSet(words.length, decisions);
  const dur = readJSON(join(d, "job.json")).probe.duration;
  const ranges = computeRanges(d, words, removed, dur, decisions.settings);
  const kept = ranges.reduce((n, [s, e]) => n + e - s, 0);
  console.log(`\n${auto.filter((m) => m.auto).length} auto cuts, ${auto.filter((m) => !m.auto).length} suggestions, ${decisions.manual.length} manual`);
  for (const m of auto) console.log(`  ${m.auto ? "CUT " : "ASK?"} [${m.from}${m.to !== m.from ? `-${m.to}` : ""}] ${m.reason.padEnd(16)} "${m.text}"`);
  console.log(`\nsource ${dur.toFixed(1)}s -> edit ~${kept.toFixed(1)}s (${ranges.length} segments)`);
  console.log(`review: node pipeline/cli.mjs words ${slug}`);
}

// Kept source ranges. Default: cut by the audio (only stretches with speech that carries a
// kept word). settings.mode = "words" falls back to word-timestamp gap tightening.
function computeRanges(d, words, removed, duration, settings = {}) {
  if (settings.mode === "words") return keptRanges(words, removed, duration, settings);
  const job = readJSON(join(d, "job.json"));
  const envFile = join(d, "envelope.json");
  let env;
  if (existsSync(envFile)) env = readJSON(envFile);
  else { env = envelope(sourcePath(d, job)); writeJSON(envFile, env); }
  const g = gateFor(env);
  const gate = settings.gate ?? g.gate;
  const ranges = speechKeptRanges(words, removed, speechRegions(env, gate), duration, { ...settings, env, quietGate: g.floor + 10 });
  console.error(`speech gate ${gate.toFixed(1)} dB (floor ${g.floor.toFixed(1)}, speech ${g.speech.toFixed(1)})`);
  return ranges;
}

// ───────────────────────────── words ─────────────────────────────
function words(slug = pos[0]) {
  const d = jobDir(slug);
  const { words } = readJSON(join(d, "transcript.raw.json"));
  const file = join(d, "cuts.json");
  const removed = existsSync(file) ? removedSet(words.length, readJSON(file)) : new Set();
  // Each line: [start–end] of its own first and last word, then the indexed words.
  const out = [];
  for (const l of lines(words, { breakGap: 0.6 })) {
    if (l.gapBefore > 0.6) out.push(`  ‹${l.gapBefore.toFixed(1)}s›`);
    const toks = [];
    for (let i = l.from; i <= l.to; i++) toks.push(removed.has(i) ? `~~${i}:${words[i].text}~~` : `${i}:${words[i].text}`);
    out.push(`[${span(l)}] ${toks.join(" ")}`);
  }
  console.log(out.join("\n"));
}

// ───────────────────────────── apply ─────────────────────────────
function apply(slug = pos[0]) {
  const d = jobDir(slug);
  const job = readJSON(join(d, "job.json"));
  const { words } = readJSON(join(d, "transcript.raw.json"));
  const decisions = readJSON(join(d, "cuts.json"));
  if (decisions.dropped?.length) {
    const list = decisions.dropped.map((m) => `"${m.text ?? `${m.from}-${m.to}`}"${m.at != null ? ` at ${m.at}s` : ""}`).join(", ");
    if (!flags["allow-dropped-cuts"]) die(`${decisions.dropped.length} manual cut(s) no longer match the transcript: ${list}.\n  Fix their text in cuts.json -> dropped (then run cuts ${slug}), delete them, or pass --allow-dropped-cuts to edit without them.`);
    console.error(`WARNING: editing without ${decisions.dropped.length} dropped manual cut(s): ${list}`);
  }
  const removed = removedSet(words.length, decisions);
  const ranges = computeRanges(d, words, removed, job.probe.duration, decisions.settings);
  const keep = ranges.map(([s, e]) => `${s}-${e}`).join(",");
  const source = jobSource(d, job);
  console.error(`cutting ${ranges.length} segments…`);
  const cutOut = join(d, "cut.mov");
  run("node", [join(MU, "transcript-cut.mjs"), "--input", source, "--transcript", join(d, "transcript.raw.json"), "--keep", keep, "--out", cutOut, "--json"], { cwd: d });
  const p = probe(cutOut);
  const vertical = p.height > p.width;
  const W = vertical ? 1080 : 1920, H = vertical ? 1920 : 1080;
  const fps = 30;
  // Two-pass loudness: measure the cut, then apply the measured values (linear when possible).
  const measured = loudness(cutOut, "highpass=f=70,");
  console.error(`measured ${describeLoudness(measured)}; conforming to ${W}x${H}@${fps}, loudness ${LOUDNESS.I} LUFS / ${LOUDNESS.TP} dBTP…`);
  const edit = join(d, "edit.mp4");
  const conformLog = ffmpegLog([
    "-y", "-i", cutOut,
    "-vf", `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${fps},format=yuv420p`,
    "-af", `highpass=f=70,${loudnormApply(measured)},aresample=48000`,
    "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-g", String(fps), "-keyint_min", String(fps),
    "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", edit,
  ]);
  const mode = parseLoudnorm(conformLog).normalization_type;
  rmSync(cutOut, { force: true });
  const ep = probe(edit);
  const result = loudness(edit);
  console.log(`loudness: ${describeLoudness(result)} (${mode}${onTarget(result) ? "" : `; WARNING: off the ${LOUDNESS.I} LUFS / ${LOUDNESS.TP} dBTP target`})`);
  // Caption words = kept source words mapped onto the edit timeline (no second ASR pass, no drops).
  const editWords = mapWords(words, removed, ranges, ep.duration, { snap: 0.6, log: (t) => console.error(t) });
  writeJSON(join(d, "transcript.json"), { words: editWords });
  const lu = (m) => ({ I: m.input_i, TP: m.input_tp, LRA: m.input_lra });
  writeJSON(join(d, "edit.json"), { W, H, fps, duration: round(ep.duration), ranges, splices: splicePoints(ranges), loudness: { target: LOUDNESS, measured: lu(measured), output: lu(result), mode } });
  const faces = trackFaces(edit);
  if (faces) { writeJSON(join(d, "faces.json"), faces); console.error(`face track: ${faces.samples.filter((x) => x.x != null).length}/${faces.samples.length} samples`); }
  console.log(`edit.mp4: ${ep.duration.toFixed(2)}s (from ${job.probe.duration.toFixed(1)}s), ${W}x${H}`);
  const leftovers = detect(editWords).filter((m) => m.auto);
  if (leftovers.length) console.log(`still in the edit (check): ${leftovers.map((m) => `"${m.text}"`).join(", ")}`);
  script(slug);
}

// ───────────────────────────── script ─────────────────────────────
function script(slug = pos[0]) {
  const d = jobDir(slug);
  const { words } = readJSON(join(d, "transcript.json"));
  const out = lines(words).map((l) => `${span(l)}  ${words.slice(l.from, l.to + 1).map((w) => w.text).join(" ")}`);
  console.log(`\npurpose: ${readJSON(join(d, "job.json")).purpose}\n`);
  console.log(out.join("\n"));
}

// ───────────────────────────── build ─────────────────────────────
function loadScreens() {
  const cat = readJSON(join(brandDir(), "screens.json"));
  const out = {};
  for (const [id, s] of Object.entries(cat.screens)) out[id] = { ...s, id, file: `${id}.png`, abs: join(brandDir(), s.path) };
  return out;
}

function build(slug = pos[0]) {
  checkBrandFresh();
  useBrand(readJSON(join(brandDir(), "brand.json")));
  const d = jobDir(slug);
  const job = readJSON(join(d, "job.json"));
  const ed = readJSON(join(d, "edit.json"));
  const { words } = readJSON(join(d, "transcript.json"));
  const bfile = join(d, "beats.json");
  if (!existsSync(bfile)) die(`write ${bfile} first (see .claude/skills/newdryve-video/SKILL.md)`);
  const spec = readJSON(bfile);
  const { W, H, duration: D } = ed;
  const L = layout(W, H);
  const screens = loadScreens();
  const proj = join(d, "project");

  if (!existsSync(join(proj, "hyperframes.json"))) {
    mkdirSync(d, { recursive: true });
    run("node", [HF, "init", "project", "--skip-skills", "--skill=hyperframes"], { cwd: d });
  }
  // Brand assets are rebuilt every time so nothing from an older brand survives in a project.
  for (const sub of ["assets/fonts", "assets/screens"]) rmSync(join(proj, sub), { recursive: true, force: true });
  rmSync(join(proj, "assets", "logo.svg"), { force: true });
  for (const sub of ["compositions", "assets/fonts", "assets/screens", "assets/sfx"]) mkdirSync(join(proj, sub), { recursive: true });
  rmSync(join(proj, "compositions"), { recursive: true, force: true });
  mkdirSync(join(proj, "compositions"));
  copyFileSync(join(d, "edit.mp4"), join(proj, "assets", "edit.mp4"));
  for (const f of readdirSync(join(brandDir(), "fonts"))) if (/\.(ttf|otf|woff2?)$/.test(f)) copyFileSync(join(brandDir(), "fonts", f), join(proj, "assets", "fonts", f));
  if (existsSync(join(brandDir(), "icon.svg"))) copyFileSync(join(brandDir(), "icon.svg"), join(proj, "assets", "icon.svg"));

  // ── beats ──
  const beats = (spec.beats ?? []).map((b, i) => ({ ...b, id: b.id ?? `b${i + 1}` }));
  if (spec.hook) beats.unshift({ type: "hook", id: "hook", start: 0.15, end: 3, text: job.purpose, ...spec.hook });
  const problems = [];
  for (const b of beats) {
    if (!(b.type in scenes) && b.type !== "punch") problems.push(`${b.id}: unknown type "${b.type}"`);
    if (!(b.end > b.start)) problems.push(`${b.id}: end must be after start`);
    if (b.start < 0 || b.end > D + 0.01) problems.push(`${b.id}: ${b.start}–${b.end} outside 0–${D}`);
    b.end = Math.min(b.end, D);
  }
  const stage = beats.filter((b) => STAGE_TYPES.has(b.type)).sort((a, z) => a.start - z.start);
  for (let i = 1; i < stage.length; i++) if (stage[i].start < stage[i - 1].end - 0.01) problems.push(`${stage[i].id} overlaps ${stage[i - 1].id}`);
  if (problems.length) die("beats.json:\n  " + problems.join("\n  "));

  // Merge stage beats into bubble intervals.
  const intervals = [];
  for (const b of stage) {
    const last = intervals.at(-1);
    if (last && b.start - last.end < 0.7) { last.end = b.end; last.beats.push(b); }
    else intervals.push({ start: b.start, end: b.end, beats: [b] });
  }
  for (const iv of intervals) iv.beats.forEach((b, k) => {
    const dur = b.end - b.start;
    b._t = { enter: k === 0 ? 0.4 : 0.12, exit: round(dur - (k === iv.beats.length - 1 && b.end < D - 0.05 ? 0.62 : 0.3)) };
  });
  for (const b of beats) if (OVERLAY_TYPES.has(b.type)) b._t = { exitOverlay: round(b.end - b.start - 0.24) };

  const ctx = { screens };
  const hosts = [];
  let z = 4;
  for (const b of beats) {
    if (b.type === "punch") continue;
    if (b.type === "phone") copyFileSync(screens[b.screen].abs, join(proj, "assets", "screens", screens[b.screen].file));
    const html = scenes[b.type](b, L, b._t, ctx);
    writeFileSync(join(proj, "compositions", `${b.id}.html`), html);
    hosts.push(`      <div id="${b.id}" data-composition-id="${b.id}" data-composition-src="compositions/${b.id}.html" data-start="${round(b.start)}" data-duration="${round(b.end - b.start)}" data-track-index="${STAGE_TYPES.has(b.type) ? 2 : 3}" data-track-kind="graphics" data-width="${W}" data-height="${H}" style="z-index:${z++}"></div>`);
  }

  // ── captions ──
  const capOpts = spec.captions ?? {};
  if (capOpts.enabled !== false) {
    const groups = captionGroups(fixCaptionWords(words, [...brandLexicon(), ...(capOpts.replace ?? [])]), L, capOpts);
    writeFileSync(join(proj, "compositions", "captions.html"), captionsScene("captions", L, groups));
    hosts.push(`      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${D}" data-track-index="4" data-track-kind="captions" data-width="${W}" data-height="${H}" style="z-index:50"></div>`);
  }

  // ── camera: bubble iris for stage beats, punch-ins ──
  // Face position: tracked per time (faces.json from apply), else beats.json "face", else a default.
  const track = existsSync(join(d, "faces.json")) ? readJSON(join(d, "faces.json")).samples.filter((x) => x.x != null) : [];
  const fallback = { ...(L.v ? { x: 0.5, y: 0.45, r: 0.27 } : { x: 0.5, y: 0.4, r: 0.17 }), ...(spec.face ?? {}) };
  const med = (a) => { const s2 = [...a].sort((x, y) => x - y); return s2[Math.floor(s2.length / 2)]; };
  const faceAt = (t0, t1) => {
    const ss = track.filter((x) => x.t >= t0 - 0.05 && x.t <= t1 + 0.05);
    if (!ss.length || spec.face?.fixed) return { fx: round(fallback.x * W), fy: round(fallback.y * H), R: round(fallback.r * W) };
    const fw = med(ss.map((x) => x.w)) * W, fh = med(ss.map((x) => x.h)) * H;
    // Centre slightly above the face box so hair and chin both fit; radius ~0.8x the face box.
    return { fx: round(med(ss.map((x) => x.x)) * W), fy: round((med(ss.map((x) => x.y)) - 0.06 * med(ss.map((x) => x.h))) * H), R: round(0.8 * Math.max(fw, fh) * (spec.face?.scale ?? 1)) };
  };
  const B = L.bubble;
  const big = Math.ceil(Math.hypot(W, H) * 1.2);
  const circ = (f, r) => `circle(${r}px at ${f.fx}px ${f.fy}px)`;
  const f0 = faceAt(0, 2);
  const camJs = [`tl.set("#cam", { transformOrigin: "${f0.fx}px ${f0.fy}px", clipPath: "${circ(f0, big)}" }, 0);`];
  const faces = [];
  for (const iv of intervals) {
    const atEnd = iv.end >= D - 0.05;
    const f = faceAt(iv.start, Math.min(iv.end, iv.start + 4));
    faces.push({ start: iv.start, ...f });
    const s = round(B.d / 2 / f.R);
    const to = `x: ${round(B.cx - f.fx)}, y: ${round(B.cy - f.fy)}, scale: ${s}, clipPath: "${circ(f, f.R)}"`;
    camJs.push(`tl.set("#cam", { transformOrigin: "${f.fx}px ${f.fy}px", clipPath: "${circ(f, big)}" }, ${round(iv.start - 0.001)});`);
    camJs.push(`tl.fromTo("#cam", { x: 0, y: 0, scale: 1, clipPath: "${circ(f, big)}" }, { ${to}, duration: 0.6, ease: "power3.inOut", immediateRender: false }, ${round(iv.start)});`);
    camJs.push(`tl.fromTo("#ring", { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 0.3, ease: "power2.out", immediateRender: false }, ${round(iv.start + 0.45)});`);
    if (atEnd) {
      // Close the bubble before the take ends (speakers reach for the camera).
      camJs.push(`tl.fromTo("#ring", { opacity: 1, scale: 1 }, { opacity: 0, scale: 0.6, duration: 0.45, ease: "power3.in", immediateRender: false }, ${round(D - 1.1)});`);
      camJs.push(`tl.fromTo("#cam", { opacity: 1 }, { opacity: 0, duration: 0.45, ease: "power3.in", immediateRender: false }, ${round(D - 1.1)});`);
    } else {
      camJs.push(`tl.fromTo("#ring", { opacity: 1 }, { opacity: 0, duration: 0.15, immediateRender: false }, ${round(iv.end - 0.55)});`);
      camJs.push(`tl.fromTo("#cam", { ${to} }, { x: 0, y: 0, scale: 1, clipPath: "${circ(f, big)}", duration: 0.55, ease: "power3.inOut", immediateRender: false }, ${round(iv.end - 0.55)});`);
    }
  }
  const inStage = (t, pad = 0.7) => intervals.some((iv) => t > iv.start - pad && t < iv.end + pad);
  const punches = beats.filter((b) => b.type === "punch").map((b) => ({ start: b.start, end: b.end, scale: b.scale ?? 1.14 }));
  if (spec.autoPunch !== false) {
    // Alternate framing on splices so jump cuts read as intentional cuts.
    let lastT = -10, zoomed = false;
    for (const t of ed.splices) {
      if (t - lastT < 2.5 || inStage(t) || punches.some((p) => t > p.start - 0.5 && t < p.end + 0.5) || t > D - 1) continue;
      zoomed = !zoomed; lastT = t;
      if (zoomed) punches.push({ start: t, end: null, scale: spec.autoPunchScale ?? 1.09, auto: true });
      else punches.at(-1).end ??= t;
    }
    for (const p of punches) if (p.end == null) p.end = Math.min(D, ...intervals.filter((iv) => iv.start > p.start).map((iv) => iv.start), p.start + 6);
  }
  for (const p of punches.sort((a, z) => a.start - z.start)) {
    if (inStage(p.start, 0.05) || inStage(p.end, 0.05)) continue;
    const pf = faceAt(p.start, p.end);
    camJs.push(`tl.set("#cam", { transformOrigin: "${pf.fx}px ${pf.fy}px" }, ${round(p.start - 0.002)});`);
    camJs.push(`tl.fromTo("#cam", { scale: 1 }, { scale: ${p.scale}, duration: 0.001, immediateRender: false }, ${round(p.start)});`);
    camJs.push(`tl.fromTo("#cam", { scale: ${p.scale} }, { scale: 1, duration: 0.001, immediateRender: false }, ${round(p.end)});`);
  }

  // ── sound effects ──
  const sfx = [];
  const sfxDur = (f) => probe(join(SFX, f)).duration;
  const addSfx = (file, at, vol) => {
    if (at < 0 || at >= D - 0.1) return;
    if (!existsSync(join(proj, "assets", "sfx", file))) copyFileSync(join(SFX, file), join(proj, "assets", "sfx", file));
    sfx.push({ file, at: round(at), dur: round(Math.min(sfxDur(file), D - at)), vol });
  };
  if (spec.sfx !== false) {
    const whooshes = ["whoosh-short.mp3", "whoosh.mp3"];
    intervals.forEach((iv, k) => addSfx(whooshes[k % 2], iv.start + 0.08, 0.28));
    for (const b of beats) {
      if (b.type === "stat") addSfx("pop.mp3", b.start + b._t.enter + 0.95, 0.32);
      if (b.type === "keyword") addSfx("pop.mp3", b.start + 0.02, 0.28);
    }
  }
  // ── music bed ──
  let musicTag = "";
  if (spec.music?.file) {
    const mf = resolve(d, spec.music.file);
    const ext = extname(mf) || ".mp3";
    copyFileSync(mf, join(proj, "assets", `music${ext}`));
    const mlen = probe(mf).duration;
    // Shorter than the video: start late so it ends with the video. Longer: trim.
    const mStart = round(spec.music.start ?? Math.max(0, D - mlen));
    const mDur = round(Math.min(mlen, D - mStart));
    musicTag = `      <audio id="music" class="clip" src="assets/music${ext}" data-start="${mStart}" data-duration="${mDur}" data-media-start="${round(spec.music.mediaStart ?? 0)}" data-track-index="5" data-volume="${spec.music.volume ?? 0.13}" data-fade-in="${spec.music.fadeIn ?? 1.5}" data-fade-out="${spec.music.fadeOut ?? 2.5}"></audio>`;
  }
  const sfxTags = sfx.map((x, i) => `      <audio id="sfx${i + 1}" class="clip" src="assets/sfx/${x.file}" data-start="${x.at}" data-duration="${x.dur}" data-track-index="${6 + (sfx.slice(0, i).some((y) => y.at + y.dur > x.at) ? 1 : 0)}" data-volume="${x.vol}"></audio>`);

  const ring = `left:${B.cx - B.d / 2 - 7}px;top:${B.cy - B.d / 2 - 7}px;width:${B.d + 14}px;height:${B.d + 14}px;`;
  const index = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: ${C.paper}; }
      #root { position: relative; width: 100%; height: 100%; }
      #stage-bg { position: absolute; inset: 0; background: ${C.paper}; z-index: 0; }
      #cam { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; z-index: 1; will-change: transform, clip-path; }
      #footage { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; object-fit: cover; }
      #ring { position: absolute; ${ring} border-radius: 50%; border: 7px solid ${C.ink}; opacity: 0; z-index: 2; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${D}" data-width="${W}" data-height="${H}" data-fps="30">
      <div id="stage-bg" data-layout-ignore></div>
      <div id="cam">
        <video id="footage" class="clip" src="assets/edit.mp4" data-start="0" data-duration="${D}" data-track-index="0" data-has-audio="true" data-volume="1" playsinline></video>
      </div>
      <div id="ring" data-layout-ignore></div>
${hosts.join("\n")}
${musicTag}
${sfxTags.join("\n")}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      ${camJs.join("\n      ")}
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
  writeFileSync(join(proj, "index.html"), index);
  writeJSON(join(d, "build.json"), { intervals: intervals.map(({ start, end, beats }) => ({ start, end, beats: beats.map((b) => b.id) })), punches, sfx, faces });
  console.log(`built ${proj}\n  ${beats.length} beats (${intervals.length} stage intervals), ${punches.length} punch-ins, ${sfx.length} sfx, ${D}s ${W}x${H}`);
  if (!flags["no-check"]) hf(slug, ["check", "--json"], true);
}

// ───────────────────────────── brand ─────────────────────────────
const DEFAULT_SCREENS = [
  "learner-home", "learner-homeNew", "learner-discover", "learner-insDetail", "learner-lessons", "learner-progress",
  "learner-onboarding", "learner-finishProfile", "learner-lessonTypes", "learner-track", "learner-bookDate", "learner-checkout",
  "instructor-iToday", "instructor-iEarnings", "instructor-iCalendar", "instructor-cancellations",
];

function brandSync() {
  const name = flags.brand ?? process.env.CP_BRAND ?? "newdryve";
  const out = brandDir(name);
  mkdirSync(out, { recursive: true });
  const cfgFile = join(out, "brand.json");
  const prev = existsSync(cfgFile) ? readJSON(cfgFile) : {};
  // Machine-specific source (repo path, remote) lives in local.json, which is gitignored: the
  // app repo may be private, and its path is personal.
  const localFile = join(out, "local.json");
  const local = existsSync(localFile) ? readJSON(localFile) : {};
  const repo = resolve(flags.repo ?? local.repo ?? die("brand-sync needs --repo <path to the app repo>"));
  const ref = flags.ref ?? prev.source?.ref ?? "origin/staging";
  const screens = flags.screens ? String(flags.screens).split(",") : prev.screens ?? DEFAULT_SCREENS;
  console.error(`syncing brand "${name}" from ${repo} @ ${ref}…`);
  const r = syncBrand({ repo, ref, out, screens });
  const remote = run("git", ["-C", repo, "remote", "get-url", "origin"]).trim();
  writeJSON(localFile, { repo, remote });
  writeJSON(cfgFile, {
    name,
    source: { ref, commit: r.head.commit, designCommit: r.head.designCommit, designDate: r.head.designDate, syncedAt: new Date().toISOString() },
    rules: "DESIGN.md at the source commit. Paper background, forest ink, mint for the one key thing, pink only as tints, hot pink only the wordmark's y. Bricolage Grotesque headings, Instrument Sans text. No serif, italic, uppercase tracked labels, gradients, shadows, glows or translucent overlays. Sentence case; headings end without a full stop.",
    palette: r.palette,
    fonts: { display: { family: "Bricolage Grotesque", bold: "BricolageGrotesque-Bold.ttf", heavy: "BricolageGrotesque-ExtraBold.ttf" }, text: { family: "Instrument Sans", 400: "InstrumentSans-Regular.ttf", 500: "InstrumentSans-Medium.ttf", 600: "InstrumentSans-SemiBold.ttf", 700: "InstrumentSans-Bold.ttf" }, versions: r.fontVersions },
    wordmark: { text: "newdryve", accent: "y" },
    screens: Object.keys(r.rendered),
  });
  // Screen catalogue: keep descriptions/regions written for screens that still exist; new ones get the drawing's title.
  const catFile = join(out, "screens.json");
  const cat = existsSync(catFile) ? readJSON(catFile) : { screens: {} };
  const next = {};
  for (const [id, info] of Object.entries(r.rendered)) {
    const old = cat.screens[id] ?? {};
    next[id] = { path: `screens/${id}.png`, width: info.width, height: info.height, title: info.title, shows: old.shows ?? info.title, use_for: old.use_for ?? "", regions: old.regions ?? {} };
  }
  writeJSON(catFile, { _help: "Rendered from the app repo's design drawings by `brand-sync`; regions are fractions of the image (x, y, w, h). Re-run brand-sync after a design change.", screens: next });
  console.log(`brand ${name}: design ${r.head.designCommit.slice(0, 8)} (${r.head.designDate}), ${Object.keys(r.rendered).length} screens, fonts ${JSON.stringify(r.fontVersions)}`);
}

// Refuse to build with a brand older than the app's latest design change (MISTAKES.md #26).
function checkBrandFresh() {
  const cfgFile = join(brandDir(), "brand.json");
  if (!existsSync(cfgFile)) die(`brand "${basename(brandDir())}" has no brand.json: run \`node pipeline/cli.mjs brand-sync --repo <app repo>\``);
  const b = readJSON(cfgFile);
  if (!b.source) { console.error(`brand "${b.name}" is hand-made (no design source to compare with)`); return; }
  const localFile = join(brandDir(), "local.json");
  const repo = existsSync(localFile) ? readJSON(localFile).repo : null;
  if (!repo || !existsSync(repo)) die(`brand "${b.name}" has no local source repo (brands/${b.name}/local.json): run \`node pipeline/cli.mjs brand-sync --repo <app repo>\``);
  if (!existsSync(join(brandDir(), "screens"))) die(`brand "${b.name}" has no rendered screens on this machine: run \`node pipeline/cli.mjs brand-sync\``);
  let head;
  try { head = designHead(repo, b.source.ref); } catch (e) { console.error(`WARNING: can't check brand freshness: ${String(e.message).split("\n")[0]}`); return; }
  if (head.designCommit !== b.source.designCommit) {
    const msg = `brand is stale: synced from design ${b.source.designCommit.slice(0, 8)}, but ${b.source.ref} has design changes up to ${head.designCommit.slice(0, 8)} (${head.designDate}). Run \`node pipeline/cli.mjs brand-sync\`.`;
    if (flags["allow-stale-brand"]) console.error(`WARNING: ${msg}`);
    else die(msg);
  } else console.error(`brand up to date with ${b.source.ref} design ${head.designCommit.slice(0, 8)} (${head.designDate})`);
}

function brandCheck() {
  checkBrandFresh();
  const b = readJSON(join(brandDir(), "brand.json"));
  const n = existsSync(join(brandDir(), "screens")) ? readdirSync(join(brandDir(), "screens")).filter((f) => f.endsWith(".png")).length : 0;
  console.log(`brand ${b.name}: ${b.source ? `design ${b.source.designCommit.slice(0, 8)} from ${b.source.ref} (${b.source.designDate}), synced ${b.source.syncedAt}` : "hand-made"}; ${n} screens; fonts ${b.fonts?.display?.family} + ${b.fonts?.text?.family}`);
}

function brandLexicon() {
  const f = join(brandDir(), "lexicon.json");
  if (!existsSync(f)) return [{ from: "New Drive", to: "Newdryve" }];
  const j = readJSON(f);
  return Array.isArray(j) ? j : j.replace ?? [];
}

// Caption text fixes: phrase replacements (merged into one timed word) and sentence capitals.
function fixCaptionWords(words, replacements) {
  const out = [];
  const toks = words.map((w) => bare(w.text));
  for (let i = 0; i < words.length; ) {
    let hit = null;
    for (const r of replacements) {
      const ft = String(r.from).split(/\s+/).map(bare);
      if (ft.every((t, k) => toks[i + k] === t)) { hit = { r, n: ft.length }; break; }
    }
    if (hit) {
      const last = words[i + hit.n - 1];
      const trail = String(last.text).match(/[^\p{L}\p{N}]+$/u)?.[0] ?? "";
      out.push({ text: hit.r.to + trail, start: words[i].start, end: last.end });
      i += hit.n;
    } else out.push({ ...words[i++] });
  }
  return out.map((w, k) => (k === 0 || /[.?!]$/.test(out[k - 1].text) ? { ...w, text: w.text.charAt(0).toUpperCase() + w.text.slice(1) } : w));
}

// ───────────────────────────── HyperFrames passthrough ─────────────────────────────
function hf(slug, args, summarize = false) {
  const proj = join(jobDir(slug), "project");
  const r = spawnSync("node", [HF, ...args], { cwd: proj, encoding: "utf8", maxBuffer: 1 << 28, stdio: summarize ? "pipe" : "inherit" });
  if (!summarize) process.exit(r.status ?? 0);
  const outText = r.stdout ?? "";
  try {
    const j = JSON.parse(outText.slice(outText.indexOf("{")));
    const findings = [...(j.errors ?? []), ...(j.findings ?? []), ...(j.lint?.findings ?? []), ...(j.issues ?? [])];
    writeFileSync(join(proj, "..", "check.json"), outText);
    console.log(`check: ${j.ok === false ? "FAIL" : "ok"} — full report in ${join(proj, "..", "check.json")}`);
    for (const f of findings.slice(0, 40)) console.log(`  ${f.severity ?? f.level ?? ""} ${f.code ?? f.rule ?? ""}: ${f.message ?? ""}${f.fix ? `  Fix: ${f.fix}` : ""}`);
  } catch {
    console.log(outText.slice(-4000), r.stderr?.slice(-2000));
  }
}

function render(slug = pos[0]) {
  const d = jobDir(slug);
  const q = flags.quality ?? "looks";
  mkdirSync(join(d, "out"), { recursive: true });
  const out = join(d, "out", `${slug}-${q}.mp4`);
  const r = spawnSync("node", [HF, "render", "--quality", q, "-o", out], { cwd: join(d, "project"), stdio: "inherit" });
  if (r.status) process.exit(r.status);
  const p = probe(out);
  console.log(`rendered ${out}  ${p.width}x${p.height} ${p.duration.toFixed(2)}s`);
}

const cmds = { "brand-sync": brandSync, "brand-check": brandCheck, doctor, ingest, transcribe: transcribeJob, purpose, cuts, words, apply, script, build, render, hf: () => hf(pos[0], pos.slice(1)) };
if (!cmds[cmd]) {
  const src = readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1);
  console.log(src.slice(0, src.findIndex((l) => !l.startsWith("//"))).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(cmd ? 1 : 0);
}
cmds[cmd]();
