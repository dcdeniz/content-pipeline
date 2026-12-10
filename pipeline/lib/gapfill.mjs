// Parakeet occasionally drops a whole phrase. Find audible stretches with no
// transcribed words and re-transcribe just those with whisper.cpp, so speech is
// never mistaken for silence and cut.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

export function whisperModel() {
  const cands = [
    process.env.ND_WHISPER_MODEL,
    join(homedir(), ".cache", "nd-video", "ggml-small.en.bin"),
    join(homedir(), ".cache", "nd-video", "ggml-base.en.bin"),
  ].filter(Boolean);
  return cands.find((p) => existsSync(p)) ?? null;
}

function parseRegions(log) {
  const ev = [...log.matchAll(/silence_(start|end): ([0-9.]+)/g)].map((m) => [m[1], Number(m[2])]);
  const dur = Number(log.match(/Duration: (\d+):(\d+):([\d.]+)/)?.slice(1).reduce((a, x, i) => a + Number(x) * [3600, 60, 1][i], 0) ?? 0);
  const out = [];
  let cur = 0;
  for (const [k, t] of ev) {
    if (k === "start") { if (t - cur > 0.05) out.push([cur, t]); }
    else cur = t;
  }
  if (dur - cur > 0.05) out.push([cur, dur]);
  return out;
}

export function fillGaps(file, words, { minLen = 0.45, log = () => {} } = {}) {
  const model = whisperModel();
  let regions;
  try {
    // silencedetect logs to stderr; capture it.
    const r = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "$0" -map 0:a:0 -af silencedetect=noise=-38dB:d=0.35 -f null - 2>&1`, file], { maxBuffer: 1 << 26 }).toString();
    regions = parseRegions(r);
  } catch (e) { log(`gap-fill skipped: ${e.message}`); return { words, filled: [] }; }
  const empty = regions.filter(([a, b]) => b - a >= minLen && !words.some((w) => w.start < b && w.end > a));
  if (!empty.length) return { words, filled: [] };
  if (!model) { log(`gap-fill: ${empty.length} untranscribed speech regions but no whisper model (set ND_WHISPER_MODEL)`); return { words, filled: [], missing: empty }; }
  const tmp = mkdtempSync(join(tmpdir(), "nd-gapfill-"));
  const added = [];
  const filled = [];
  try {
    for (const [a0, b0] of empty) {
      const a = Math.max(0, a0 - 0.25), b = b0 + 0.25;
      const wav = join(tmp, "seg.wav");
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(a), "-to", String(b), "-i", file, "-map", "0:a:0", "-ar", "16000", "-ac", "1", wav]);
      execFileSync("whisper-cli", ["-m", model, "-f", wav, "-ml", "1", "-sow", "-oj", "-of", join(tmp, "seg"), "-np"], { stdio: "ignore" });
      const j = JSON.parse(readFileSync(join(tmp, "seg.json"), "utf8"));
      const ws = (j.transcription ?? [])
        .map((s) => ({ text: s.text.trim(), start: a + s.offsets.from / 1000, end: a + s.offsets.to / 1000 }))
        .filter((w) => w.text)
        // keep only words that overlap the silent-to-Parakeet region (not neighbours already transcribed)
        .filter((w) => w.end > a0 - 0.05 && w.start < b0 + 0.05 && !words.some((x) => x.start < w.end && x.end > w.start));
      // Drop sound annotations whisper writes as "(door opens)" / "[MUSIC]", which span several tokens.
      let depth = 0;
      for (let k = ws.length - 1; k >= 0; k--) ws[k]._i = k;
      const spoken = ws.filter((w) => {
        const open = /^[(\[*]/.test(w.text);
        if (open) depth++;
        const inside = depth > 0;
        if (/[)\]*]$/.test(w.text)) depth = Math.max(0, depth - 1);
        return !inside;
      });
      ws.length = 0; ws.push(...spoken.map(({ _i, ...w }) => w));
      if (ws.length) {
        added.push(...ws.map((w) => ({ ...w, filled: true })));
        filled.push({ start: a0, end: b0, text: ws.map((w) => w.text).join(" ") });
      }
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  const merged = [...words, ...added].sort((x, y) => x.start - y.start);
  return { words: merged, filled };
}

// Silence intervals [[a, b], ...] from ffmpeg silencedetect.
export function silences(file, { noise = -38, minSilence = 0.25 } = {}) {
  const r = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "$0" -map 0:a:0 -af silencedetect=noise=${noise}dB:d=${minSilence} -f null - 2>&1`, file], { maxBuffer: 1 << 26 }).toString();
  const ev = [...r.matchAll(/silence_(start|end): ([0-9.]+)/g)].map((m) => [m[1], Number(m[2])]);
  const out = [];
  let open = null;
  for (const [k, t] of ev) {
    if (k === "start") open = t;
    else if (open != null) { out.push([open, t]); open = null; }
  }
  if (open != null) out.push([open, Infinity]);
  return out;
}

// ASR word spans often swallow the pause next to them (Parakeet stretches the
// word before a long pause across the whole silence). Trim silence off each
// word's edges so pauses become visible gaps the cutter can tighten.
export function snapToAudio(words, sil, { minTrim = 0.3, margin = 0.06, minWord = 0.12 } = {}) {
  return words.map((w) => {
    let { start, end } = w;
    for (const [a, b] of sil) {
      // Only trim long stretches, and keep a margin: soft onsets/tails sit under the noise gate.
      if (a <= start + 0.02 && b < end && b - start > minTrim) start = b - margin;
      if (b >= end - 0.02 && a > start && end - a > minTrim) end = a + margin;
    }
    if (end - start < minWord) end = start + minWord;
    return start === w.start && end === w.end ? w : { ...w, start: Math.round(start * 1000) / 1000, end: Math.round(end * 1000) / 1000, snapped: true };
  });
}
