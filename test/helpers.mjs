// Build a word list from "text@start-end" specs, or [text, start, end] tuples.
export function W(...specs) {
  return specs.map((s) => {
    if (Array.isArray(s)) return { text: s[0], start: s[1], end: s[2] };
    const m = s.match(/^(.*)@([\d.]+)-([\d.]+)$/);
    return { text: m[1], start: Number(m[2]), end: Number(m[3]) };
  });
}

// Evenly timed words from a sentence: each word 0.3 s with a 0.05 s gap.
export function sentence(text, t0 = 0, dur = 0.3, gap = 0.05) {
  return text.split(/\s+/).filter(Boolean).map((t, i) => ({ text: t, start: +(t0 + i * (dur + gap)).toFixed(3), end: +(t0 + i * (dur + gap) + dur).toFixed(3) }));
}
