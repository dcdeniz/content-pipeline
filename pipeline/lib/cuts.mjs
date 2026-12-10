// Cut detection and cut-range compilation for talking-head footage.
// Pure functions: words in, decisions/ranges out. No I/O.

export const FILLERS = new Set([
  "um", "umm", "uh", "uhh", "uhm", "er", "erm", "err", "ah", "ahh", "eh",
  "hmm", "hm", "mm", "mmm", "mhm",
]);

// Words that are fillers only sometimes: flagged for review, never auto-cut.
export const SOFT_FILLERS = new Set(["like", "basically", "literally", "actually", "so"]);

// Short real words that must never be read as a false start of the next word.
const COMMON_SHORT = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "do", "for", "go", "he", "her",
  "his", "i", "if", "in", "is", "it", "its", "me", "my", "no", "not", "of", "on", "or", "our",
  "out", "she", "so", "the", "to", "up", "us", "we", "you", "your", "all", "any", "how", "now",
  "one", "two", "who", "why", "was", "had", "has", "get", "got", "per", "pay", "off", "own",
]);

export const DEFAULTS = {
  gapWithin: 0.14, // pause left between words inside a sentence after a cut (s)
  gapSentence: 0.28, // pause left after . ? ! (s)
  maxGap: 0.32, // gaps longer than this are breaths/dead air and get tightened
  lead: 0.12, // kept before the first word
  tail: 0.45, // kept after the last word
};

export function bare(text) {
  return String(text).toLowerCase().replace(/^[^\p{L}\p{N}£$€%]+|[^\p{L}\p{N}%]+$/gu, "");
}

const endsSentence = (t) => /[.?!]["')\]]?$/.test(String(t).trim());

// Parakeet occasionally glues a stuttered word onto the next one ("on on-cancellations").
// Split such tokens so the stutter becomes an addressable word.
export function splitGluedStutters(words) {
  const out = [];
  for (const w of words) {
    const prev = out.at(-1);
    const m = String(w.text).match(/^([\p{L}']+)-(.+)$/u);
    if (prev && m && bare(m[1]) === bare(prev.text)) {
      const total = w.end - w.start;
      const share = Math.max(0.12, Math.min(0.5, (m[1].length / w.text.length) * total));
      out.push({ text: m[1], start: w.start, end: w.start + share, split: true });
      out.push({ text: m[2], start: w.start + share, end: w.end, split: true });
    } else out.push({ ...w });
  }
  return out;
}

// Returns [{ from, to, reason, text, auto }] word-index spans proposed for removal.
export function detect(words) {
  const n = words.length;
  const b = words.map((w) => bare(w.text));
  const marks = [];
  const taken = new Array(n).fill(false);
  const span = (from, to, reason, auto) => {
    for (let k = from; k <= to; k++) taken[k] = true;
    marks.push({ from, to, reason, auto, text: words.slice(from, to + 1).map((w) => w.text).join(" ") });
  };

  for (let i = 0; i < n; i++) if (FILLERS.has(b[i])) span(i, i, "filler", true);

  // Repeated runs: "I I", "on the on the", "we're gonna we're gonna". Cut the first copy.
  for (let len = 4; len >= 1; len--) {
    for (let i = 0; i + 2 * len <= n; i++) {
      if (taken.slice(i, i + len).some(Boolean)) continue;
      let same = true;
      for (let k = 0; k < len; k++) if (!b[i + k] || b[i + k] !== b[i + len + k]) same = false;
      if (!same) continue;
      // "that that" can be grammatical; still cut, it's almost always a stutter on camera.
      span(i, i + len - 1, len === 1 ? "repeat" : "repeated-phrase", true);
    }
  }

  // Cut-off words ("can-", "instru—") and prefix false starts ("instru instructors").
  for (let i = 0; i < n - 1; i++) {
    if (taken[i]) continue;
    const raw = String(words[i].text);
    if (/[-—–]$/.test(raw)) { span(i, i, "cut-off", true); continue; }
    const w = b[i], next = b[i + 1];
    if (w.length >= 2 && !COMMON_SHORT.has(w) && next.length > w.length + 1 && next.startsWith(w)) {
      span(i, i, "false-start?", false);
    }
  }

  for (let i = 0; i < n; i++) if (!taken[i] && SOFT_FILLERS.has(b[i]) && i === 0) span(i, i, "soft-filler?", false);

  return marks.sort((a, z) => a.from - z.from);
}

// Build the set of removed word indices from a decisions file.
export function removedSet(n, decisions) {
  const removed = new Set();
  for (const m of decisions.auto ?? []) if (m.enabled !== false && (m.auto || m.enabled)) for (let k = m.from; k <= m.to; k++) removed.add(k);
  for (const m of decisions.manual ?? []) for (let k = m.from; k <= m.to; k++) removed.add(k);
  for (const k of decisions.restore ?? []) removed.delete(k);
  for (const k of removed) if (k < 0 || k >= n) throw new Error(`word index ${k} out of range 0..${n - 1}`);
  return removed;
}

// Kept time ranges of the source, after removing words and tightening every gap.
export function keptRanges(words, removed, duration, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const kept = words.map((w, i) => ({ ...w, i })).filter((w) => !removed.has(w.i));
  if (!kept.length) throw new Error("every word is removed");
  const ranges = [];
  const first = kept[0], last = kept.at(-1);
  let start = Math.max(0, first.start - o.lead, first.i > 0 ? words[first.i - 1].end : 0);
  const end = Math.min(duration, last.end + o.tail, last.i < words.length - 1 ? words[last.i + 1].start : Infinity);
  for (let k = 0; k < kept.length - 1; k++) {
    const a = kept[k], z = kept[k + 1];
    const hadRemoval = z.i - a.i > 1;
    const gap = z.start - a.end;
    const target = endsSentence(a.text) ? o.gapSentence : o.gapWithin;
    if (!hadRemoval && gap <= o.maxGap) continue;
    if (gap <= target) {
      // Removed words sat inside a tiny gap (merged token timing): cut tight on the boundary.
      if (hadRemoval) { ranges.push([start, a.end]); start = z.start; }
      continue;
    }
    const keepAfter = target * 0.55;
    ranges.push([start, a.end + keepAfter]);
    start = z.start - (target - keepAfter);
  }
  ranges.push([start, end]);
  return ranges
    .map(([s, e]) => [round(s), round(e)])
    .filter(([s, e]) => e - s >= 0.06);
}

// Map a source time to the edited timeline (null if it was cut).
export function mapTime(ranges, t) {
  let acc = 0;
  for (const [s, e] of ranges) {
    if (t >= s && t <= e) return round(acc + (t - s));
    acc += e - s;
  }
  return null;
}

export function splicePoints(ranges) {
  const pts = [];
  let acc = 0;
  for (let k = 0; k < ranges.length - 1; k++) {
    acc += ranges[k][1] - ranges[k][0];
    pts.push(round(acc));
  }
  return pts;
}

// Caption words for the edit: the kept source words mapped through the kept ranges onto the
// edited timeline. A word is placed in the range holding its midpoint (else any range it
// overlaps) and clipped to that range. Words that fall wholly inside a cut are dropped.
// opts.snap: a kept word whose ASR time fell into a cut pause within `snap` seconds of kept
// audio is placed at that edge instead of dropped (ASR often times a word into the pause
// beside its real audio). Output is in time order and never overlaps.
export function mapWords(words, removed, ranges, duration = Infinity, opts = {}) {
  const snap = opts.snap ?? 0;
  const out = [];
  let acc = 0;
  const offsets = ranges.map(([s0, e0]) => { const o = acc; acc += e0 - s0; return o; });
  words.forEach((w, i) => {
    if (removed.has(i)) return;
    const mid = (w.start + w.end) / 2;
    let k = ranges.findIndex(([s0, e0]) => mid >= s0 && mid <= e0);
    if (k < 0) k = ranges.findIndex(([s0, e0]) => w.end > s0 && w.start < e0);
    let st, en;
    if (k < 0) {
      let best = null;
      ranges.forEach(([s0, e0], j) => {
        const dist = w.end < s0 ? s0 - w.end : w.start - e0;
        if (dist >= 0 && dist <= snap && (!best || dist < best.dist)) best = { j, dist, before: w.end < s0 };
      });
      if (!best) { if (snap) opts.log?.(`  caption: dropped "${w.text}" @${w.start.toFixed(2)} (no kept audio near it)`); return; }
      k = best.j;
      const [s0, e0] = ranges[k], dur = Math.min(0.3, w.end - w.start, e0 - s0);
      [st, en] = best.before ? [s0, s0 + dur] : [e0 - dur, e0];
    } else {
      st = Math.max(w.start, ranges[k][0]); en = Math.min(w.end, ranges[k][1]);
    }
    const s0 = ranges[k][0];
    out.push({ text: w.text, start: round(offsets[k] + st - s0), end: round(Math.min(duration, offsets[k] + en - s0)) });
  });
  out.sort((a, z) => a.start - z.start);
  for (let k = 1; k < out.length; k++) if (out[k].start < out[k - 1].end) out[k - 1].end = round(Math.max(out[k - 1].start + 0.05, out[k].start));
  return out;
}

export const round = (x) => Math.round(x * 1000) / 1000;
