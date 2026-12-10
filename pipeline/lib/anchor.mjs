// Re-find manual cuts after the transcript changes. Pure functions, no I/O.
//
// A manual cut is stored as { text, at } (plus from/to word indexes, which go stale when the
// transcript is regenerated). It is re-found by its words: exactly when possible, otherwise
// by a tolerant match on normalised tokens, preferring the match closest to `at`.
import { bare } from "./cuts.mjs";

// Lower case, no surrounding punctuation, no apostrophes or hyphens: "Everyone's," -> "everyones".
export const norm = (t) => bare(t).replace(/['’`]/g, "").replace(/[-–—]/g, "");
export const tokens = (text) => String(text ?? "").split(/\s+/).map(norm).filter(Boolean);

// One character apart (for words of 4+ letters): a respelling, not a different word.
function nearSpelling(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

// Token edit distance with insertions and deletions only (a different word costs 2: one out,
// one in). A respelled word counts as a match at cost 0.5. This makes "one word more or less"
// cost 1 while a substituted word costs 2, so a window never trades a stored word for a new one.
export function tokenDistance(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const sub = a[i - 1] === b[j - 1] ? 0 : nearSpelling(a[i - 1], b[j - 1]) ? 0.5 : Infinity;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + sub);
    }
    prev = cur;
  }
  return prev[n];
}

// Largest token distance accepted for a stored cut of n tokens.
export const maxDistance = (n) => Math.max(1, Math.round(n * 0.4));

// Returns { cut, fuzzy, matchedText } or null when nothing matches within `maxShift` seconds of `at`.
// `cut` is the manual entry with fresh from/to/at; the stored `text` is kept so the next run anchors
// on the same words. `matchedText` is set only for fuzzy matches.
export function reanchor(words, m, { maxShift = 3 } = {}) {
  const toks = tokens(m.text);
  if (!toks.length) {
    // Index-only entry: stamp it with its current text so later re-runs can find it.
    if (!(m.from >= 0) || !(m.to < words.length) || m.to < m.from) return null;
    return { cut: { ...m, text: words.slice(m.from, m.to + 1).map((w) => w.text).join(" "), at: words[m.from].start }, fuzzy: false };
  }
  const b = words.map((w) => norm(w.text));
  const n = toks.length;
  const limit = maxDistance(n);
  let best = null;
  for (let i = 0; i < b.length; i++) {
    if (!b[i]) continue;
    const shift = Math.abs(words[i].start - (m.at ?? words[i].start));
    if (shift > maxShift) continue;
    for (let L = Math.max(1, n - 2); L <= n + 2 && i + L <= b.length; L++) {
      const d = tokenDistance(toks, b.slice(i, i + L));
      if (d > limit) continue;
      // Lowest distance first, then closest to the stored time, then the length nearest the stored one.
      const key = [d, shift, Math.abs(L - n)];
      if (!best || lexLess(key, best.key)) best = { i, L, d, key };
    }
  }
  if (!best) return null;
  const { i, L, d } = best;
  const matchedText = words.slice(i, i + L).map((w) => w.text).join(" ");
  const { matchedText: _old, ...rest } = m;
  return {
    cut: { ...rest, from: i, to: i + L - 1, at: words[i].start, ...(d > 0 ? { matchedText } : {}) },
    fuzzy: d > 0,
    ...(d > 0 ? { matchedText } : {}),
  };
}

function lexLess(a, b) {
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] < b[k];
  return false;
}

// Re-anchor every manual cut (and every previously dropped one, which may match again).
// Returns { manual, dropped, fuzzy: [{ text, matchedText, at }] }.
export function reanchorAll(words, cuts, opts) {
  const manual = [], dropped = [], fuzzy = [];
  for (const m of cuts) {
    const r = reanchor(words, m, opts);
    if (!r) {
      const { from, to, matchedText, ...keep } = m;
      dropped.push(m.text ? keep : m);
      continue;
    }
    manual.push(r.cut);
    if (r.fuzzy) fuzzy.push({ text: m.text, matchedText: r.matchedText, at: r.cut.at });
  }
  return { manual, dropped, fuzzy };
}
