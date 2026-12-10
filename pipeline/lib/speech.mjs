// Cut by the audio, not by word timestamps: keep only stretches where someone is
// actually speaking. ASR word spans swallow pauses; the energy envelope doesn't.
import { execFileSync } from "node:child_process";

const WIN = 0.02; // 20 ms analysis windows

// Per-window RMS level in dB for the first audio stream.
export function envelope(file) {
  const out = execFileSync("sh", ["-c",
    `ffmpeg -hide_banner -loglevel error -i "$0" -map 0:a:0 -ac 1 -ar 16000 -af "asetnsamples=${Math.round(16000 * WIN)},astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-" -f null -`, file],
    { maxBuffer: 1 << 28 }).toString();
  const v = [];
  let t = null;
  for (const line of out.split("\n")) {
    const pt = line.match(/pts_time:([\d.]+)/);
    if (pt) t = Number(pt[1]);
    const m = line.match(/RMS_level=(\S+)/);
    if (m && t != null) v.push({ t, db: /inf/.test(m[1]) ? -120 : Number(m[1]) });
  }
  return v;
}

const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))];

// Gate between the room's noise floor and the speech level, measured per take.
export function gateFor(env) {
  const db = env.map((x) => x.db).sort((a, b) => a - b);
  const floor = pct(db, 0.1), speech = pct(db, 0.9);
  return { floor, speech, gate: floor + Math.max(6, 0.4 * (speech - floor)) };
}

// Speech regions [[a, b]]: windows above the gate, merging dips shorter than `bridge`.
export function speechRegions(env, gate, { bridge = 0.15, minLen = 0.06 } = {}) {
  const out = [];
  let s = null, lastLoud = null;
  for (const { t, db } of env) {
    if (db >= gate) {
      if (s == null) s = t;
      else if (t - lastLoud > bridge) { out.push([s, lastLoud + WIN]); s = t; }
      lastLoud = t;
    }
  }
  if (s != null) out.push([s, lastLoud + WIN]);
  return out.filter(([a, b]) => b - a >= minLen);
}

// Kept ranges: speech regions that carry a kept word, minus removed words, padded.
export function speechKeptRanges(words, removed, regions, duration, opts = {}) {
  const pre = opts.pre ?? 0.07, post = opts.post ?? 0.1, minPiece = opts.minPiece ?? 0.08;
  const kept = words.map((w, i) => ({ ...w, i })).filter((w) => !removed.has(w.i));
  const overlaps = (a, b, w) => Math.min(b, w.end) - Math.max(a, w.start);

  // 1. Speech regions that overlap a kept word (drops breaths, rustles, script-reading silence).
  let pieces = regions
    .filter(([a, b]) => kept.some((w) => overlaps(a, b, w) > 0.03))
    .map(([a, b]) => [Math.max(0, a - pre), Math.min(duration, b + post)]);

  // 2. A kept word no region touches (a very quiet word): keep only the audible part of its
  //    span (ASR spans often include the pause next to the word).
  const env = opts.env, quiet = opts.quietGate;
  for (const w of kept) {
    if (pieces.some(([a, b]) => overlaps(a, b, w) > 0.02)) continue;
    if (!env) continue;
    // Only the loudest contiguous burst inside the span; isolated noise flickers don't count.
    const span = env.filter((x) => x.t >= w.start && x.t < w.end);
    const bursts = speechRegions(span, quiet, { bridge: 0.05, minLen: 0.06 });
    if (!bursts.length) continue;
    const energy = ([a, b]) => span.filter((x) => x.t >= a && x.t < b).reduce((n, x) => n + 10 ** (x.db / 10), 0);
    const [a, b] = bursts.sort((p, q) => energy(q) - energy(p))[0];
    pieces.push([Math.max(0, a - pre), Math.min(duration, b + post)]);
  }

  // 3. Remove the stretch between the kept neighbours of every removed run.
  const cuts = [];
  for (let i = 0; i < words.length; i++) {
    if (!removed.has(i)) continue;
    let j = i;
    while (j + 1 < words.length && removed.has(j + 1)) j++;
    const before = kept.filter((w) => w.i < i).at(-1);
    const after = kept.find((w) => w.i > j);
    const a = before ? Math.max(before.end + 0.03, words[i].start - 0.05) : 0;
    const b = after ? Math.min(after.start - 0.03, words[j].end + 0.05) : duration;
    if (b > a) cuts.push([a, b]);
    i = j;
  }
  pieces = subtract(merge(pieces), cuts);
  return merge(pieces).filter(([a, b]) => b - a >= minPiece).map(([a, b]) => [r3(a), r3(b)]);
}

function merge(rs) {
  const s = [...rs].sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const r of s) {
    const last = out.at(-1);
    if (last && r[0] <= last[1] + 0.001) last[1] = Math.max(last[1], r[1]);
    else out.push([...r]);
  }
  return out;
}

function subtract(rs, cuts) {
  let out = rs;
  for (const [ca, cb] of cuts) {
    out = out.flatMap(([a, b]) => {
      if (cb <= a || ca >= b) return [[a, b]];
      const parts = [];
      if (ca > a) parts.push([a, ca]);
      if (cb < b) parts.push([cb, b]);
      return parts;
    });
  }
  return out;
}

const r3 = (x) => Math.round(x * 1000) / 1000;
