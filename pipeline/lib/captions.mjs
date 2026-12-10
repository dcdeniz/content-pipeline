// Caption text corrections: brand lexicon + per-video replacements. Pure, no I/O.
//
//   const rules = rulesFrom(readJSON("brands/<brand>/lexicon.json"), spec.captions?.replace);
//   const fixed = applyReplacements(words, rules);
//
// Matching is case-insensitive on whole words, ignoring the punctuation around them. The
// punctuation before the first matched word and after the last is kept ("new drive," ->
// "Newdryve,"). A multi-word match becomes one caption word timed from the first word's
// start to the last word's end.

const LEAD = /^[^\p{L}\p{N}£$€]+/u;
const TRAIL = /[^\p{L}\p{N}%]+$/u;
const core = (t) => String(t).toLowerCase().replace(LEAD, "").replace(TRAIL, "");
const lead = (t) => String(t).match(LEAD)?.[0] ?? "";
const trail = (t) => String(t).match(TRAIL)?.[0] ?? "";

// Rules from any mix of: a lexicon file ({ replace: { from: to } } or { replace: [{ from, to }] }),
// a plain { from: to } map, or an array of { from, to } (beats.json captions.replace).
// A later source overrides an earlier one for the same phrase. Longest phrases match first.
export function rulesFrom(...sources) {
  const byKey = new Map();
  for (const src of sources) {
    if (!src) continue;
    const list = Array.isArray(src) ? src : src.replace ?? (typeof src === "object" ? src : []);
    const pairs = Array.isArray(list) ? list.map((r) => [r.from, r.to]) : Object.entries(list).filter(([k]) => !k.startsWith("_"));
    for (const [from, to] of pairs) {
      const toks = String(from ?? "").split(/\s+/).map(core).filter(Boolean);
      if (!toks.length || to == null || String(to).trim() === "") continue;
      byKey.set(toks.join(" "), { from: String(from), to: String(to), toks });
    }
  }
  return [...byKey.values()].sort((a, b) => b.toks.length - a.toks.length);
}

// Apply rules to caption words [{ text, start, end, ... }]. Returns new words; replaced words get
// `replaced: "<original text>"`. Inner words of a multi-word match must not carry punctuation
// between them ("New. Drive" is two sentences, not the brand).
export function applyReplacements(words, rules) {
  if (!rules?.length) return words.map((w) => ({ ...w }));
  const cores = words.map((w) => core(w.text));
  const out = [];
  for (let i = 0; i < words.length;) {
    const rule = rules.find((r) => matchesAt(words, cores, i, r.toks));
    if (!rule) { out.push({ ...words[i] }); i++; continue; }
    const first = words[i], last = words[i + rule.toks.length - 1];
    const original = words.slice(i, i + rule.toks.length).map((w) => w.text).join(" ");
    out.push({ ...first, text: lead(first.text) + rule.to + trail(last.text), start: first.start, end: last.end, replaced: original });
    i += rule.toks.length;
  }
  return out;
}

function matchesAt(words, cores, i, toks) {
  if (i + toks.length > words.length) return false;
  for (let k = 0; k < toks.length; k++) {
    if (cores[i + k] !== toks[k]) return false;
    if (k > 0 && lead(words[i + k].text)) return false;
    if (k < toks.length - 1 && trail(words[i + k].text)) return false;
  }
  return true;
}
