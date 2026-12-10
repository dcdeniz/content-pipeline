import { test } from "node:test";
import assert from "node:assert/strict";
import { detect, keptRanges, mapTime, mapWords, removedSet, splicePoints, splitGluedStutters } from "../pipeline/lib/cuts.mjs";
import { W, sentence } from "./helpers.mjs";

const spans = (marks) => marks.map((m) => [m.from, m.to, m.reason, m.auto]);

test("detect: fillers are auto-cut", () => {
  const m = detect(sentence("I um think erm that's right."));
  assert.deepEqual(spans(m), [[1, 1, "filler", true], [3, 3, "filler", true]]);
});

test("detect: a repeated word cuts the first copy", () => {
  assert.deepEqual(spans(detect(sentence("I I think so."))), [[0, 0, "repeat", true]]);
});

test("detect: a repeated phrase cuts the first copy", () => {
  assert.deepEqual(spans(detect(sentence("on the on the road."))), [[0, 1, "repeated-phrase", true]]);
});

test("detect: repeats ignore case and punctuation", () => {
  assert.deepEqual(spans(detect(sentence("Done, done."))), [[0, 0, "repeat", true]]);
});

test("detect: glued stutters are split, then cut as a repeat", () => {
  const words = splitGluedStutters(W("lose@0-0.3", "on@0.4-0.6", "on-cancellations.@0.7-1.6"));
  assert.deepEqual(words.map((w) => w.text), ["lose", "on", "on", "cancellations."]);
  assert.ok(words[2].end > words[2].start && words[3].start === words[2].end && words[3].end === 1.6);
  assert.deepEqual(spans(detect(words)), [[1, 1, "repeat", true]]);
});

test("detect: hyphenated words that are not stutters stay whole", () => {
  const words = splitGluedStutters(W("a@0-0.2", "well-known@0.3-0.8", "fact.@0.9-1.2"));
  assert.deepEqual(words.map((w) => w.text), ["a", "well-known", "fact."]);
});

test("detect: cut-off words are auto-cut, prefix false starts only suggested", () => {
  const m = detect(sentence("We can- we will. Our instru instructors care."));
  assert.deepEqual(spans(m), [[1, 1, "cut-off", true], [5, 5, "false-start?", false]]);
});

test("detect: short common words are never false starts", () => {
  assert.deepEqual(detect(sentence("in instructors we trust.")), []);
});

test("detect: a leading soft filler is a suggestion", () => {
  assert.deepEqual(spans(detect(sentence("So, here we go."))), [[0, 0, "soft-filler?", false]]);
});

test("removedSet: auto, enabled suggestions, manual and restore", () => {
  const d = {
    auto: [{ from: 0, to: 0, auto: true }, { from: 1, to: 1, auto: false }, { from: 2, to: 2, auto: false, enabled: true }, { from: 3, to: 3, auto: true, enabled: false }],
    manual: [{ from: 5, to: 6 }],
    restore: [6],
  };
  assert.deepEqual([...removedSet(8, d)].sort(), [0, 2, 5]);
  assert.throws(() => removedSet(3, { manual: [{ from: 2, to: 3 }] }), /out of range/);
});

test("keptRanges: no removals and short gaps -> one range with lead and tail", () => {
  const words = sentence("this is fine.", 1);
  assert.deepEqual(keptRanges(words, new Set(), 10), [[0.88, 2.45]]);
});

test("keptRanges: tail stops at the clip end, lead at zero", () => {
  const words = W("hi@0.05-0.4", "there.@0.45-0.9");
  assert.deepEqual(keptRanges(words, new Set(), 1.0), [[0, 1]]);
});

test("keptRanges: a long gap inside a sentence is tightened to gapWithin", () => {
  const words = W("hello@0-0.5", "world.@1.5-2");
  const r = keptRanges(words, new Set(), 5, { lead: 0, tail: 0 });
  assert.equal(r.length, 2);
  const kept = r[0][1] - words[0].end + (words[1].start - r[1][0]);
  assert.ok(Math.abs(kept - 0.14) < 0.002, `kept ${kept}`);
});

test("keptRanges: a gap after a sentence end is tightened to gapSentence", () => {
  const words = W("Hello.@0-0.5", "World.@1.5-2");
  const r = keptRanges(words, new Set(), 5, { lead: 0, tail: 0 });
  const kept = r[0][1] - words[0].end + (words[1].start - r[1][0]);
  assert.ok(Math.abs(kept - 0.28) < 0.002, `kept ${kept}`);
});

test("keptRanges: settings override the gaps", () => {
  const words = W("Hello.@0-0.5", "World.@1.5-2");
  const r = keptRanges(words, new Set(), 5, { lead: 0, tail: 0, gapSentence: 0.5 });
  assert.ok(Math.abs(r[0][1] - words[0].end + (words[1].start - r[1][0]) - 0.5) < 0.002);
});

test("keptRanges: gaps up to maxGap are left alone", () => {
  const words = W("a@0-0.3", "b@0.6-0.9");
  assert.equal(keptRanges(words, new Set(), 2).length, 1);
});

test("keptRanges: removed first and last words are not kept", () => {
  const words = W("um@0-0.4", "hello@0.5-0.9", "world.@1.0-1.4", "uh@1.5-1.9");
  const r = keptRanges(words, new Set([0, 3]), 3);
  assert.equal(r.length, 1);
  assert.ok(r[0][0] >= 0.4 && r[0][0] <= 0.5, `start ${r[0][0]}`);
  assert.ok(r[0][1] >= 1.4 && r[0][1] <= 1.5, `end ${r[0][1]}`);
});

test("keptRanges: a removal inside a tiny gap is cut tight on the word edges", () => {
  // "on" sits between two words with no room around it (merged token timing).
  const words = W("lose@0-0.5", "on@0.5-0.6", "cancellations.@0.6-1.2");
  const r = keptRanges(words, new Set([1]), 2, { lead: 0, tail: 0 });
  assert.deepEqual(r, [[0, 0.5], [0.6, 1.2]]);
});

test("keptRanges: a removal with room around it leaves gapWithin", () => {
  const words = W("I@0-0.3", "um@0.5-0.9", "think.@1.2-1.6");
  const r = keptRanges(words, new Set([1]), 2, { lead: 0, tail: 0 });
  assert.equal(r.length, 2);
  assert.ok(Math.abs(r[0][1] - 0.3 + (1.2 - r[1][0]) - 0.14) < 0.002);
});

test("keptRanges: everything removed throws", () => {
  assert.throws(() => keptRanges(W("um@0-1"), new Set([0]), 1), /every word/);
});

test("mapTime and splicePoints follow the kept ranges", () => {
  const ranges = [[0, 1], [2, 3.5], [5, 6]];
  assert.equal(mapTime(ranges, 0.5), 0.5);
  assert.equal(mapTime(ranges, 2.25), 1.25);
  assert.equal(mapTime(ranges, 1.5), null);
  assert.deepEqual(splicePoints(ranges), [1, 2.5]);
});

test("mapWords: kept words land on the edit timeline", () => {
  const words = W("hello@0.1-0.5", "um@1.2-1.8", "world.@2.1-2.5");
  const ranges = [[0, 1], [2, 3]];
  assert.deepEqual(mapWords(words, new Set([1]), ranges, 2), [
    { text: "hello", start: 0.1, end: 0.5 },
    { text: "world.", start: 1.1, end: 1.5 },
  ]);
});

test("mapWords: a word straddling a cut is clipped to its range", () => {
  const words = W("a@0.2-0.4", "straddle@0.9-1.3", "b@2.2-2.4");
  assert.deepEqual(mapWords(words, new Set(), [[0, 1], [2, 3]]).map((w) => [w.text, w.start, w.end]), [
    ["a", 0.2, 0.4], ["straddle", 0.9, 1], ["b", 1.2, 1.4],
  ]);
});

test("mapWords: words wholly inside a cut are dropped, end clipped to duration", () => {
  const words = W("a@0.2-0.4", "lost@1.2-1.4", "b@2.2-2.9");
  assert.deepEqual(mapWords(words, new Set(), [[0, 1], [2, 3]], 1.8).map((w) => [w.text, w.start, w.end]), [
    ["a", 0.2, 0.4], ["b", 1.2, 1.8],
  ]);
});

test("mapWords: the whole pipeline keeps every kept word, in order", () => {
  const words = [...sentence("So um we we start here.", 0), ...sentence("Then a long pause.", 4)];
  const marks = detect(words);
  const removed = removedSet(words.length, { auto: marks });
  const ranges = keptRanges(words, removed, 6);
  const mapped = mapWords(words, removed, ranges, 6);
  assert.deepEqual(mapped.map((w) => w.text), words.filter((_, i) => !removed.has(i)).map((w) => w.text));
  for (let i = 1; i < mapped.length; i++) assert.ok(mapped[i].start >= mapped[i - 1].end - 1e-9);
});

test("mapWords: with snap, a word timed into a cut pause lands on the nearest kept edge", () => {
  const words = [{ text: "pick", start: 0.5, end: 0.9 }, { text: "that.", start: 1.1, end: 1.6 }, { text: "The", start: 2.2, end: 2.4 }];
  const ranges = [[0, 1], [2, 3]];
  assert.deepEqual(mapWords(words, new Set(), ranges, 2).map((w) => w.text), ["pick", "The"]);
  const snapped = mapWords(words, new Set(), ranges, 2, { snap: 0.6 });
  assert.deepEqual(snapped.map((w) => w.text), ["pick", "that.", "The"]);
  assert.ok(snapped[1].end <= 1 && snapped[1].start >= snapped[0].start);
});
