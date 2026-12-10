// Compare the purpose sentence with what is actually said: plain keyword overlap, no model.

const STOP = new Set(`a about above after again against all also am an and any are aren't as at be because been before being
below between both but by can can't could did didn't do does doesn't doing don't down during each few for from further get
gets getting got had has have having he her here here's hers him his how how's i i'm if in into is isn't it it's its just
let's like make makes me more most much must my no nor not now of off on once one only or other our ours out over own really
same she should so some such than that that's the their them then there there's these they they're this those through to
too under until up us very was we we're were what what's when where which while who why will with won't would you you'll
you're your yours yourself year years way ways thing things lot lots go going gonna want need needs know video`.split(/\s+/));

export function stem(word) {
  let w = String(word).toLowerCase().replace(/[’']/g, "'").replace(/'s$/, "").replace(/[^\p{L}\p{N}]/gu, "");
  for (const suf of ["ingly", "ing", "edly", "ed", "ies", "es", "s", "ly"]) {
    if (suf === "s" && /(ss|us|is)$/.test(w)) continue;
    if (w.endsWith(suf) && w.length - suf.length >= 4) { w = w.slice(0, -suf.length) + (suf === "ies" ? "y" : ""); break; }
  }
  return w;
}

// Distinct content-word stems of a text, in order.
export function contentWords(text) {
  const out = [];
  for (const raw of String(text).split(/[\s/—–-]+/)) {
    const w = raw.toLowerCase().replace(/[’']/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (!w || STOP.has(w) || /^\d+$/.test(w) || w.length < 3) continue;
    const s = stem(w);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

const related = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)));

// { content, found, missing, overlap, ok }. ok is false when fewer than `minOverlap` of the
// purpose's content words occur in the transcript (or it has none).
export function purposeCheck(purpose, words, { minOverlap = 0.5 } = {}) {
  const content = contentWords(purpose);
  const said = new Set(contentWords(words.map((w) => w.text).join(" ")));
  const found = content.filter((c) => [...said].some((s) => related(c, s)));
  const missing = content.filter((c) => !found.includes(c));
  const overlap = content.length ? found.length / content.length : 0;
  return { content, found, missing, overlap, ok: content.length > 0 && overlap >= minOverlap };
}
