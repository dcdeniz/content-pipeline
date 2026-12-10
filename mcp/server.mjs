#!/usr/bin/env node
// content-pipeline MCP server (stdio, zero dependencies).
//
// Exposes the pipeline as tools and enforces one fixed sequence for every video:
//   1 cp_start → 2 cp_confirm_cuts → 3 cp_apply → 4 cp_set_beats → 5 cp_build
//   → 6 cp_review + cp_approve → 7 cp_render
// Each tool refuses to run before its earlier steps are done, clears later steps when an
// earlier one is redone, and ends its result with the next step to take.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as wf from "../pipeline/lib/workflow.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const CLI = join(ROOT, "pipeline", "cli.mjs");
const VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version ?? "0.0.0";

// Data directory: the plugin's userConfig (data_dir), else CP_HOME, else ~/.content-pipeline.
const configured = (v) => v && !v.includes("${") ? v : null;
const CP_HOME = resolve(configured(process.env.CP_DATA_DIR) ?? configured(process.env.CP_HOME) ?? join(homedir(), ".content-pipeline"));
const JOBS = join(CP_HOME, "jobs");
const BRANDS = join(CP_HOME, "brands");
const ENV = { ...process.env, CP_HOME };
delete ENV.CP_JOBS;

// ───────────────────────────── engine ─────────────────────────────
function cli(args, { cwd = ROOT } = {}) {
  return new Promise((done) => {
    const p = spawn(process.execPath, [CLI, ...args], { cwd, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (b) => (out += b));
    p.stderr.on("data", (b) => (out += b));
    p.on("close", (code) => done({ code, out: clean(out) }));
  });
}
const clean = (s) => s.replace(/\x1b\[[0-9;]*m/g, "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
const tail = (s, n = 6000) => (s.length > n ? "…" + s.slice(-n) : s);

const jobDir = (slug) => {
  if (!slug || /[/\\]/.test(slug)) throw new Error("slug is required (see cp_jobs)");
  const d = join(JOBS, slug);
  if (!existsSync(join(d, "job.json"))) throw new Error(`no job "${slug}" in ${JOBS} (see cp_jobs)`);
  return d;
};
const readJSON = (p) => JSON.parse(readFileSync(p, "utf8"));
const writeJSON = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
const brandOf = (d) => readJSON(join(d, "job.json")).brand ?? "newdryve";

async function run(args, d) {
  const r = await cli(args);
  if (r.code !== 0) throw new Error(tail(r.out));
  return r.out;
}

// ───────────────────────────── tools ─────────────────────────────
const S = (props, required = []) => ({ type: "object", properties: props, required, additionalProperties: false });
const str = (description) => ({ type: "string", description });
const slugP = { slug: str("The job id returned by cp_start (see cp_jobs).") };

const tools = [
  {
    name: "cp_status",
    description: "The seven-step checklist for a job: what is done and the exact next tool to call. Call this whenever unsure what to do next.",
    inputSchema: S(slugP, ["slug"]),
    run: async ({ slug }) => wf.describe(wf.load(jobDir(slug))),
  },
  {
    name: "cp_jobs",
    description: "List every job (video) with its next step.",
    inputSchema: S({}),
    run: async () => {
      if (!existsSync(JOBS)) return `No jobs yet in ${JOBS}. Start one with cp_start.`;
      const rows = readdirSync(JOBS).filter((s) => existsSync(join(JOBS, s, "job.json"))).map((s) => {
        const d = join(JOBS, s), j = readJSON(join(d, "job.json")), n = wf.nextStep(wf.load(d));
        return `${s}: ${j.purpose ?? ""}  [next: ${n ? n.tool : "done"}]`;
      });
      return rows.length ? rows.join("\n") : "No jobs yet. Start one with cp_start.";
    },
  },
  {
    name: "cp_setup_check",
    description: "Check that every tool the pipeline needs is installed (ffmpeg, Parakeet, whisper.cpp + model, HyperFrames, media-use, Chrome) and print install lines for anything missing. Run once on a new machine.",
    inputSchema: S({}),
    run: async () => `Data directory: ${CP_HOME}\n\n` + (await cli(["doctor"])).out,
  },
  {
    name: "cp_brand_status",
    description: "Show the brand a video will use and whether it matches the product's current design (the build refuses a stale brand).",
    inputSchema: S({ brand: str("Brand name (default newdryve).") }),
    run: async ({ brand }) => {
      const r = await cli(["brand-check", "--brand", brand ?? "newdryve"]);
      return r.out + (r.code ? "\n\nFix: cp_brand_sync (from the product repo) or cp_brand_create (by hand)." : "");
    },
  },
  {
    name: "cp_brand_sync",
    description: "Build a brand from the product repo's current design source on its remote branch (Newdryve layout: DESIGN.md, theme2.js, design/redesign-2026, pinned fonts). Renders real app screens. Needs Chrome and network.",
    inputSchema: S({
      repo: str("Path to a clone of the product repo (remembered after the first sync)."),
      ref: str("Remote ref to read (default origin/staging)."),
      brand: str("Brand name (default newdryve)."),
      screens: { type: "array", items: { type: "string" }, description: "Design screen names to render (default: the common learner and instructor screens)." },
    }),
    run: async ({ repo, ref, brand, screens }) => {
      const args = ["brand-sync", "--brand", brand ?? "newdryve"];
      if (repo) args.push("--repo", repo);
      if (ref) args.push("--ref", ref);
      if (screens?.length) args.push("--screens", screens.join(","));
      return run(args);
    },
  },
  {
    name: "cp_brand_create",
    description: "Create a brand by hand for any product: palette, fonts, wordmark and real product screenshots. Use when there is no design repo to sync from.",
    inputSchema: S({
      name: str("Brand id, kebab-case."),
      palette: { type: "object", description: "Hex colours. paper (background), card, ink (text), fg2 (secondary text), mint (the one highlight accent), mintSoft, pinkTint, pinkSoft, hotPink (wordmark accent letter), grey, grey2, line, faint, onPrimary (text on ink).", additionalProperties: { type: "string" } },
      display_font: { type: "object", description: "{ family, bold: <path to .ttf/.otf>, heavy: <path> }", additionalProperties: { type: "string" } },
      text_font: { type: "object", description: "{ family, 400: <path>, 500: <path>, 600: <path>, 700: <path> }", additionalProperties: { type: "string" } },
      wordmark: { type: "object", description: "{ text, accent } — accent is the one letter drawn in hotPink.", additionalProperties: { type: "string" } },
      screens: {
        type: "array",
        description: "Real product screenshots (portrait phone screens).",
        items: { type: "object", properties: { id: { type: "string" }, image: { type: "string", description: "Path to a PNG" }, shows: { type: "string" }, use_for: { type: "string" }, regions: { type: "object", description: "Named highlights {x,y,w,h} in px of the screenshot scaled to 390 wide." } }, required: ["id", "image", "shows"] },
      },
    }, ["name", "palette", "display_font", "text_font"]),
    run: async (a) => createBrand(a),
  },
  {
    name: "cp_screens",
    description: "List a brand's real app screens: what each shows, what to use it for, and its named highlight regions. Use when planning phone beats.",
    inputSchema: S({ brand: str("Brand name (default newdryve).") }),
    run: async ({ brand }) => {
      const f = join(BRANDS, brand ?? "newdryve", "screens.json");
      if (!existsSync(f)) return `Brand "${brand ?? "newdryve"}" has no screens yet. Run cp_brand_sync or cp_brand_create.`;
      const c = readJSON(f).screens;
      return Object.entries(c).map(([id, s]) => `${id}: ${s.shows}${s.use_for ? `\n  use for: ${s.use_for}` : ""}${Object.keys(s.regions ?? {}).length ? `\n  regions: ${Object.keys(s.regions).join(", ")}` : ""}`).join("\n");
    },
  },
  // ── the seven steps ──
  {
    name: "cp_start",
    description: "Step 1. Start a new edit: ingest a raw talking-head video, transcribe it (Parakeet, with Whisper filling any phrase it missed), detect fillers and repeats, and check the purpose against what is said.",
    inputSchema: S({
      video: str("Absolute path to the raw video."),
      purpose: str("One sentence: what the video is for, e.g. 'How much do instructors lose a year on cancellations?'"),
      slug: str("Optional job id (default: date + purpose)."),
      music: str("Optional absolute path to a music track to lay under the voice."),
      brand: str("Brand name (default newdryve)."),
    }, ["video", "purpose"]),
    run: async ({ video, purpose, slug, music, brand }) => {
      if (!existsSync(video)) throw new Error(`video not found: ${video}`);
      if (music && !existsSync(music)) throw new Error(`music not found: ${music}`);
      const args = ["ingest", resolve(video), "--purpose", purpose];
      if (slug) args.push("--slug", slug);
      const out = await run(args);
      const id = slug ?? out.match(/job: (\S+)/)?.[1];
      if (!id) throw new Error(`could not read the job id from:\n${tail(out)}`);
      const d = jobDir(id);
      const job = readJSON(join(d, "job.json"));
      job.brand = brand ?? "newdryve";
      if (music) job.music = resolve(music);
      writeJSON(join(d, "job.json"), job);
      const s = wf.complete(d, "ingest");
      return `Job: ${id}\n\n${tail(out)}${wf.nextLine(s)}`;
    },
  },
  {
    name: "cp_transcript",
    description: "The raw transcript with word indexes; struck-through words (~~…~~) are already cut; long pauses are shown. Read it fully before cp_confirm_cuts.",
    inputSchema: S(slugP, ["slug"]),
    run: async ({ slug }) => { jobDir(slug); return run(["words", slug]); },
  },
  {
    name: "cp_confirm_cuts",
    description: "Step 2. Confirm the cuts after reading cp_transcript. Add flubbed takes, restarts and false starts as manual cuts anchored by their exact words. Call it even with nothing to add.",
    inputSchema: S({
      ...slugP,
      manual: { type: "array", description: "Extra cuts: { text: exact words as printed, at: start seconds, reason }.", items: { type: "object", properties: { text: { type: "string" }, at: { type: "number" }, reason: { type: "string" } }, required: ["text", "at"] } },
      keep_auto: { type: "array", items: { type: "integer" }, description: "Word indexes of automatic cuts to keep in the video instead (a repeat that was meant)." },
    }, ["slug"]),
    run: async ({ slug, manual = [], keep_auto = [] }) => {
      const d = jobDir(slug);
      wf.requireBefore(d, "review_cuts");
      const f = join(d, "cuts.json");
      const c = existsSync(f) ? readJSON(f) : {};
      const byText = new Map((c.manual ?? []).map((m) => [`${m.text}@${m.at}`, m]));
      for (const m of manual) byText.set(`${m.text}@${m.at}`, { text: m.text, at: m.at, reason: m.reason ?? "manual" });
      c.manual = [...byText.values()];
      c.restore = [...new Set([...(c.restore ?? []), ...keep_auto])];
      writeJSON(f, c);
      const out = await run(["cuts", slug]);
      const after = readJSON(f);
      if (after.dropped?.length) throw new Error(`These cuts don't match the transcript; fix their text exactly as printed by cp_transcript:\n${after.dropped.map((m) => `  "${m.text}" @${m.at}`).join("\n")}\n\n${tail(out, 2000)}`);
      const s = wf.complete(d, "review_cuts", { manual: c.manual.length });
      return `${tail(out)}${wf.nextLine(s)}`;
    },
  },
  {
    name: "cp_apply",
    description: "Step 3. Make the cut: keep only stretches where the speaker is talking (no silence, breaths or script-reading pauses), remove the confirmed cuts, conform to 1080x1920 or 1920x1080, set loudness to -16 LUFS, track the face. Returns the edited script with times.",
    inputSchema: S(slugP, ["slug"]),
    run: async ({ slug }) => {
      const d = jobDir(slug);
      wf.requireBefore(d, "apply");
      const out = await run(["apply", slug]);
      const s = wf.complete(d, "apply");
      return `${tail(out, 9000)}${wf.nextLine(s)}`;
    },
  },
  {
    name: "cp_script",
    description: "The edited script, one sentence per line, with start–end times on the edited timeline. Plan beats against these times.",
    inputSchema: S(slugP, ["slug"]),
    run: async ({ slug }) => { const d = jobDir(slug); wf.requireBefore(d, "beats"); return run(["script", slug]); },
  },
  {
    name: "cp_set_beats",
    description:
      "Step 4. Set the graphics plan for the edited video. plan = { hook?: {text, kicker?, start?, end?}, beats: [...], captions?: {replace?: [{from,to}]}, autoPunch?: bool }. " +
      "Beat types (times in seconds on the edited timeline): " +
      "stat {value, prefix?, suffix?, decimals?, label, kicker?}; bars {title, bars:[{label, value, display?, highlight?, at?}], kicker?}; " +
      "list {title, items:[{text, at?}], kicker?}; quote {text, kicker?}; phone {screen, highlight?: region name, highlightAt?, title, sub?, scroll?, zoom?}; " +
      "cta {line, sub?, button?}; keyword {text} (a pill over the footage); punch {scale?} (zoom on the face). " +
      "Stage beats (stat, bars, list, quote, phone, cta) shrink the speaker into a bubble and must not overlap. Mark the one key phrase with **double asterisks**. Music given to cp_start is added automatically.",
    inputSchema: S({ ...slugP, plan: { type: "object", description: "The plan (see the tool description)." } }, ["slug", "plan"]),
    run: async ({ slug, plan }) => {
      const d = jobDir(slug);
      wf.requireBefore(d, "beats");
      const problems = validatePlan(d, plan);
      if (problems.length) throw new Error(`The plan has problems; nothing was saved:\n  ${problems.join("\n  ")}`);
      const job = readJSON(join(d, "job.json"));
      const out = { ...plan };
      if (job.music && !out.music) out.music = { file: job.music, volume: 0.13 };
      writeJSON(join(d, "beats.json"), out);
      const s = wf.complete(d, "beats", { beats: plan.beats.length });
      return `Saved ${plan.beats.length} beats${plan.hook ? " and a hook" : ""}.${wf.nextLine(s)}`;
    },
  },
  {
    name: "cp_build",
    description: "Step 5. Build the HyperFrames project from the plan (brand checked against the product's current design) and run every check. Fails with the findings if any check fails.",
    inputSchema: S(slugP, ["slug"]),
    run: async ({ slug }) => {
      const d = jobDir(slug);
      wf.requireBefore(d, "build");
      const out = await run(["build", slug, "--brand", brandOf(d)]);
      const check = existsSync(join(d, "check.json")) ? readCheck(join(d, "check.json")) : null;
      if (!check || check.ok === false) throw new Error(`The build did not pass its checks; fix the plan (cp_set_beats) and build again.\n\n${tail(out)}`);
      const s = wf.complete(d, "build", { built: stamp(d) });
      return `${tail(out, 4000)}${wf.nextLine(s)}`;
    },
  },
  {
    name: "cp_review",
    description: "Step 6a. Render still frames from the middle of every beat (plus the opening and the end) and return them as images to inspect. Required before cp_approve.",
    inputSchema: S(slugP, ["slug"]),
    run: async ({ slug }) => {
      const d = jobDir(slug);
      wf.requireBefore(d, "review");
      const ed = readJSON(join(d, "edit.json"));
      const plan = readJSON(join(d, "beats.json"));
      const marks = [{ t: 1.0, what: "opening" }];
      if (plan.hook) marks.push({ t: ((plan.hook.start ?? 0.15) + (plan.hook.end ?? 3)) / 2, what: "hook" });
      for (const b of plan.beats) if (b.type !== "punch") marks.push({ t: b.type === "cta" ? Math.min(b.end - 0.6, b.start + 2) : (b.start + b.end) / 2, what: `${b.type}${b.text ? ` "${String(b.text).replace(/\*\*/g, "")}"` : b.title ? ` "${String(b.title).replace(/\*\*/g, "")}"` : b.line ? ` "${String(b.line).replace(/\*\*/g, "")}"` : ""}` });
      marks.push({ t: Math.max(0, ed.duration - 0.4), what: "last frame" });
      marks.sort((a, z) => a.t - z.t);
      const at = marks.map((m) => m.t.toFixed(2)).join(",");
      const out = await run(["hf", slug, "snapshot", "--at", at]);
      const sheets = [...out.matchAll(/(\S+contact-sheet[^\s]*\.jpg)/g)].map((m) => m[1]);
      if (!sheets.length) throw new Error(`no contact sheet produced:\n${tail(out)}`);
      const images = sheets.map((p) => ({ type: "image", data: shrink(p), mimeType: "image/jpeg" }));
      wf.setNote(d, "reviewed", stamp(d));
      const key = marks.map((m, i) => `${i + 1}. ${m.t.toFixed(2)}s ${m.what}`).join("\n");
      return { content: [{ type: "text", text: `Frames, in order:\n${key}\n\nCheck each: text inside the frame and not clipped; captions below the face; the screen and highlight match the line; brand look (no stray colours). Fix with cp_set_beats → cp_build → cp_review, or approve with cp_approve.` }, ...images] };
    },
  },
  {
    name: "cp_approve",
    description: "Step 6b. Approve the reviewed frames of the current build. Only accepted after cp_review on this exact build.",
    inputSchema: S({ ...slugP, notes: str("What you checked, one line.") }, ["slug", "notes"]),
    run: async ({ slug, notes }) => {
      const d = jobDir(slug);
      const s0 = wf.requireBefore(d, "review");
      if (s0.reviewed !== stamp(d)) throw new Error("This build hasn't been reviewed. Call cp_review first and look at every frame.");
      const s = wf.complete(d, "review", { notes });
      return `Approved.${wf.nextLine(s)}`;
    },
  },
  {
    name: "cp_render",
    description: "Step 7. Render the delivery MP4 and verify it: length matches the edit, loudness -17 to -15 LUFS, no pause longer than 0.7 s. Returns the file path.",
    inputSchema: S({ ...slugP, quality: { type: "string", enum: ["draft", "looks", "delivery"], description: "Default delivery." }, copy_to: str("Optional folder to copy the finished file into.") }, ["slug"]),
    run: async ({ slug, quality = "delivery", copy_to }) => {
      const d = jobDir(slug);
      wf.requireBefore(d, "render");
      const out = await run(["render", slug, "--quality", quality]);
      const file = out.match(/rendered (\S+\.mp4)/)?.[1];
      if (!file || !existsSync(file)) throw new Error(`render produced no file:\n${tail(out)}`);
      const v = await verify(d, file);
      if (v.problems.length) throw new Error(`Rendered ${file}, but it failed verification:\n  ${v.problems.join("\n  ")}`);
      let final = file;
      if (copy_to) { mkdirSync(copy_to, { recursive: true }); final = join(resolve(copy_to), `${slug}.mp4`); copyFileSync(file, final); }
      const s = wf.complete(d, "render", { file: final, ...v.facts });
      return `Done: ${final}\n${v.summary}${wf.nextLine(s)}`;
    },
  },
];

// ───────────────────────────── helpers ─────────────────────────────
const stamp = (d) => {
  const f = join(d, "project", "index.html");
  return existsSync(f) ? String(statSync(f).mtimeMs) : "none";
};

function readCheck(f) {
  const t = readFileSync(f, "utf8");
  try { return JSON.parse(t.slice(t.indexOf("{"))); } catch { return null; }
}

// Contact sheets can be large; scale to 1400 px wide JPEG for the model.
function shrink(p) {
  const out = p.replace(/\.jpg$/, ".mcp.jpg");
  try {
    spawnSyncSafe("ffmpeg", ["-y", "-loglevel", "error", "-i", p, "-vf", "scale='min(1400,iw)':-2", "-q:v", "4", out]);
    return readFileSync(out).toString("base64");
  } catch { return readFileSync(p).toString("base64"); }
}
const spawnSyncSafe = (bin, args) => execFileSync(bin, args, { stdio: "ignore" });

// ffmpeg writes its measurements to stderr.
function ffmpegText(args) {
  const r = spawnSync("ffmpeg", args, { encoding: "utf8", maxBuffer: 1 << 26 });
  return `${r.stdout ?? ""}${r.stderr ?? ""}`;
}

async function verify(d, file) {
  const ed = readJSON(join(d, "edit.json"));
  const dur = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());
  const loud = ffmpegText(["-hide_banner", "-nostats", "-i", file, "-af", "ebur128", "-f", "null", "-"]);
  const I = Number(loud.match(/Summary:[\s\S]*?I:\s*(-?[\d.]+) LUFS/)?.[1]);
  const sil = ffmpegText(["-hide_banner", "-nostats", "-i", file, "-af", "silencedetect=noise=-40dB:d=0.7", "-f", "null", "-"]);
  const gaps = [...sil.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t < dur - 1.2);
  const problems = [];
  if (Math.abs(dur - ed.duration) > 0.15) problems.push(`length ${dur.toFixed(2)} s, expected ${ed.duration} s`);
  if (!Number.isFinite(I)) problems.push("could not measure loudness");
  else if (!(I >= -17 && I <= -15)) problems.push(`loudness ${I} LUFS, expected -17 to -15`);
  if (gaps.length) problems.push(`pauses over 0.7 s at ${gaps.map((t) => t.toFixed(1) + " s").join(", ")}`);
  const summary = `Verified: ${dur.toFixed(2)} s, ${I} LUFS integrated, no pause over 0.7 s. Loudness was measured, not listened to.`;
  return { problems, summary, facts: { duration: dur, lufs: I } };
}

function validatePlan(d, plan) {
  const p = [];
  const ed = readJSON(join(d, "edit.json"));
  const D = ed.duration;
  if (!plan || !Array.isArray(plan.beats)) return ["plan.beats must be an array"];
  const types = new Set(["stat", "bars", "list", "quote", "phone", "cta", "keyword", "punch"]);
  const stage = new Set(["stat", "bars", "list", "quote", "phone", "cta"]);
  const brand = brandOf(d);
  const catFile = join(BRANDS, brand, "screens.json");
  const cat = existsSync(catFile) ? readJSON(catFile).screens : {};
  plan.beats.forEach((b, i) => {
    const id = `beats[${i}] (${b.type})`;
    if (!types.has(b.type)) p.push(`${id}: unknown type`);
    if (!(Number.isFinite(b.start) && Number.isFinite(b.end) && b.end > b.start)) p.push(`${id}: needs start < end`);
    if (b.start < 0 || b.end > D + 0.01) p.push(`${id}: ${b.start}–${b.end} is outside the edit (0–${D})`);
    const need = { stat: ["value", "label"], bars: ["bars"], list: ["items"], quote: ["text"], phone: ["screen"], cta: ["line"], keyword: ["text"] }[b.type] ?? [];
    for (const k of need) if (b[k] == null) p.push(`${id}: missing "${k}"`);
    if (b.type === "phone" && b.screen) {
      if (!cat[b.screen]) p.push(`${id}: no screen "${b.screen}" in brand "${brand}" (see cp_screens)`);
      else if (typeof b.highlight === "string" && !cat[b.screen].regions?.[b.highlight]) p.push(`${id}: screen "${b.screen}" has no region "${b.highlight}" (regions: ${Object.keys(cat[b.screen].regions ?? {}).join(", ") || "none"})`);
    }
    for (const k of ["text", "title", "line", "label", "button", "kicker"]) if (typeof b[k] === "string" && /!/.test(b[k])) p.push(`${id}: no exclamation marks (brand rule)`);
  });
  const st = plan.beats.filter((b) => stage.has(b.type)).sort((a, z) => a.start - z.start);
  for (let i = 1; i < st.length; i++) if (st[i].start < st[i - 1].end - 0.01) p.push(`${st[i].type} at ${st[i].start} overlaps ${st[i - 1].type} at ${st[i - 1].start}–${st[i - 1].end}`);
  if (plan.hook && plan.hook.end && plan.hook.end > D) p.push("hook ends after the video");
  return p;
}

function createBrand({ name, palette, display_font, text_font, wordmark, screens = [] }) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error("name must be kebab-case");
  const dir = join(BRANDS, name);
  mkdirSync(join(dir, "fonts"), { recursive: true });
  mkdirSync(join(dir, "screens"), { recursive: true });
  const font = (src) => {
    if (!src || !existsSync(src)) throw new Error(`font file not found: ${src}`);
    copyFileSync(src, join(dir, "fonts", basename(src)));
    return basename(src);
  };
  const fonts = {
    display: { family: display_font.family, bold: font(display_font.bold), heavy: font(display_font.heavy ?? display_font.bold) },
    text: { family: text_font.family, 400: font(text_font["400"]), 500: font(text_font["500"] ?? text_font["400"]), 600: font(text_font["600"] ?? text_font["700"]), 700: font(text_font["700"]) },
  };
  const cat = {};
  for (const s of screens) {
    if (!existsSync(s.image)) throw new Error(`screen image not found: ${s.image}`);
    copyFileSync(s.image, join(dir, "screens", `${s.id}.png`));
    const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", s.image]).toString().trim().split(",").map(Number);
    cat[s.id] = { path: `screens/${s.id}.png`, width: w, height: h, title: s.id, shows: s.shows, use_for: s.use_for ?? "", regions: s.regions ?? {} };
  }
  writeJSON(join(dir, "brand.json"), { name, palette, fonts, wordmark: wordmark ?? { text: name, accent: "" }, screens: Object.keys(cat) });
  writeJSON(join(dir, "screens.json"), { _help: "Hand-made brand. Regions are px of the screenshot scaled to 390 wide.", screens: cat });
  return `Brand "${name}" created in ${dir} with ${screens.length} screens. Use it with cp_start { brand: "${name}" }.`;
}

// ───────────────────────────── MCP stdio protocol ─────────────────────────────
const INSTRUCTIONS =
  "content-pipeline edits a raw talking-head video into a finished, branded, captioned social clip. " +
  "Every video goes through the same seven steps in order: cp_start → cp_confirm_cuts → cp_apply → cp_set_beats → cp_build → cp_review + cp_approve → cp_render. " +
  "Tools refuse to run out of order and say what to do next; cp_status shows the checklist. Load the content-pipeline skill for the editing rules.";

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const reply = (id, result) => send({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") {
    return reply(id, { protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "content-pipeline", version: VERSION }, instructions: INSTRUCTIONS });
  }
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") return reply(id, { tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  if (method === "tools/call") {
    const t = tools.find((x) => x.name === params?.name);
    if (!t) return fail(id, -32602, `unknown tool ${params?.name}`);
    try {
      const r = await t.run(params.arguments ?? {});
      return reply(id, typeof r === "string" ? { content: [{ type: "text", text: r }] } : r);
    } catch (e) {
      return reply(id, { content: [{ type: "text", text: String(e?.message ?? e) }], isError: true });
    }
  }
  if (id !== undefined && !method?.startsWith("notifications/")) return fail(id, -32601, `method not found: ${method}`);
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { fail(null, -32700, "parse error"); continue; }
    handle(msg).catch((e) => msg.id !== undefined && fail(msg.id, -32603, String(e?.message ?? e)));
  }
});
process.stdin.on("end", () => process.exit(0));
