// Group words into lines for review: one line per sentence, also broken at long pauses.
// Each line carries its own first word's start and last word's end. Pure, no I/O.

export const endsSentence = (t) => /[.?!]["')\]]?$/.test(String(t).trim());

// [{ from, to, start, end, gapBefore }]. `breakGap`: also start a new line after a pause
// longer than this (seconds); `gapBefore` is the pause before the line's first word.
export function lines(words, { breakGap = Infinity } = {}) {
  const out = [];
  let cur = null;
  words.forEach((w, i) => {
    const gap = i ? w.start - words[i - 1].end : 0;
    if (cur && gap > breakGap) { out.push(cur); cur = null; }
    if (!cur) cur = { from: i, to: i, start: w.start, end: w.end, gapBefore: Math.max(0, gap) };
    cur.to = i;
    cur.end = w.end;
    if (endsSentence(w.text)) { out.push(cur); cur = null; }
  });
  if (cur) out.push(cur);
  return out;
}

export const span = (l, digits = 2) => `${l.start.toFixed(digits)}–${l.end.toFixed(digits)}`;
