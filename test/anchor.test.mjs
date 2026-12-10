import { test } from "node:test";
import assert from "node:assert/strict";
import { reanchor, reanchorAll, tokenDistance, tokens } from "../pipeline/lib/anchor.mjs";
import { sentence } from "./helpers.mjs";

const T = (text, t0 = 0) => sentence(text, t0);

test("tokens normalise case, punctuation, apostrophes and hyphens", () => {
  assert.deepEqual(tokens("Everyone's   UP. Well-known!"), ["everyones", "up", "wellknown"]);
});

test("tokenDistance: one word more or less costs 1, a different word 2, a respelling 0.5", () => {
  assert.equal(tokenDistance(["a", "b"], ["a", "b"]), 0);
  assert.equal(tokenDistance(["a", "b"], ["a"]), 1);
  assert.equal(tokenDistance(["a", "b"], ["x", "a", "b"]), 1);
  assert.equal(tokenDistance(["a", "b"], ["a", "c"]), 2);
  assert.equal(tokenDistance(["instructor"], ["instructors"]), 0.5);
});

test("exact match: indexes and time refreshed, not fuzzy", () => {
  const words = T("Do you need an instructor? Do you need an instructor of the same gender?");
  const r = reanchor(words, { text: "Do you need an instructor?", at: 0, reason: "restart" });
  assert.equal(r.fuzzy, false);
  assert.deepEqual([r.cut.from, r.cut.to, r.cut.at, r.cut.reason], [0, 4, 0, "restart"]);
  assert.equal(r.cut.matchedText, undefined);
});

test("exact match prefers the occurrence closest to at", () => {
  const words = T("Done. Then this. Done. And that.");
  const r = reanchor(words, { text: "Done.", at: words[3].start + 0.2 });
  assert.equal(r.cut.from, 3);
});

test("shifted indexes: the same words found after new words appear before them", () => {
  const before = T("our philosophy is that nervous is normal");
  const m = reanchor(before, { text: "that", at: before[3].start }).cut;
  // A re-transcription adds two words at the start; indexes shift by two, times barely move.
  const after = [{ text: "So,", start: -0.8, end: -0.6 }, { text: "yeah.", start: -0.5, end: -0.3 }, ...before];
  const r = reanchor(after, m);
  assert.equal(r.fuzzy, false);
  assert.deepEqual([r.cut.from, r.cut.to], [5, 5]);
  assert.equal(after[r.cut.from].text, "that");
});

test("fuzzy: a word fewer at the end ('Everyone's up.' -> 'Everyone's')", () => {
  const words = T("Everyone's Everyone's unique.");
  const r = reanchor(words, { text: "Everyone's up.", at: 0, reason: "false start" });
  assert.equal(r.fuzzy, true);
  assert.deepEqual([r.cut.from, r.cut.to], [0, 0]);
  assert.equal(r.matchedText, "Everyone's");
  assert.equal(r.cut.text, "Everyone's up.", "the stored text is kept");
  assert.equal(r.cut.matchedText, "Everyone's");
});

test("fuzzy: a word more at the start, and a respelled word", () => {
  const words = T("So the goal will always be to ensure that you, the learner, are fine.");
  const r = reanchor(words, { text: "goal will always be to ensure that you, the learners,", at: 0.3 });
  assert.equal(r.fuzzy, true);
  assert.equal(words[r.cut.from].text, "goal");
  assert.equal(words[r.cut.to].text, "learner,");
});

test("fuzzy never swaps a stored word for a different one", () => {
  const words = T("the car is here");
  // "a car" may lose its first word ("car"), but "the" is never taken in place of "a".
  const r = reanchor(words, { text: "a car", at: 0 });
  assert.deepEqual([r.cut.from, r.cut.to, r.matchedText], [1, 1, "car"]);
  assert.equal(reanchor(words, { text: "a bus", at: 0 }), null);
});

test("no match: different words, or the right words too far from at", () => {
  const words = T("nothing like the stored text here at all");
  assert.equal(reanchor(words, { text: "Everyone's up.", at: 0 }), null);
  const far = T("Everyone's up. Everyone's unique.", 20);
  assert.equal(reanchor(far, { text: "Everyone's up.", at: 0 }), null);
});

test("index-only entries are stamped with text, out-of-range ones dropped", () => {
  const words = T("one two three");
  assert.deepEqual(reanchor(words, { from: 1, to: 2 }).cut, { from: 1, to: 2, text: "two three", at: words[1].start });
  assert.equal(reanchor(words, { from: 2, to: 5 }), null);
});

test("reanchorAll: keeps matches, reports fuzzy ones, and keeps dropped cuts without indexes", () => {
  const words = T("Everyone's Everyone's unique. Some more words here.");
  const r = reanchorAll(words, [
    { text: "Everyone's up.", at: 0, from: 7, to: 8 },
    { text: "Some more", at: 1.4 },
    { text: "never said", at: 1, from: 2, to: 3, reason: "x" },
  ]);
  assert.deepEqual(r.manual.map((m) => [m.from, m.to]), [[0, 0], [3, 4]]);
  assert.deepEqual(r.fuzzy, [{ text: "Everyone's up.", matchedText: "Everyone's", at: 0 }]);
  assert.deepEqual(r.dropped, [{ text: "never said", at: 1, reason: "x" }]);
});
