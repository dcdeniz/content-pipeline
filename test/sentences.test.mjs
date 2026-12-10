import { test } from "node:test";
import assert from "node:assert/strict";
import { lines, span } from "../pipeline/lib/sentences.mjs";
import { W } from "./helpers.mjs";

const words = W("Do@1.0-1.2", "you?@1.2-1.5", "Yes.@2.0-2.3", "It@4.0-4.2", "is@4.3-4.5", "fine@4.6-5.0");

test("each sentence spans its own first word's start to its last word's end", () => {
  assert.deepEqual(lines(words).map((l) => [l.from, l.to, l.start, l.end]), [[0, 1, 1.0, 1.5], [2, 2, 2.0, 2.3], [3, 5, 4.0, 5.0]]);
});

test("a sentence never starts at the previous sentence's end when there is a pause", () => {
  const ls = lines(words);
  assert.equal(ls[1].start, 2.0);
  assert.notEqual(ls[1].start, ls[0].end);
});

test("breakGap splits lines at long pauses and records the pause", () => {
  const ws = W("Nervous@0-0.4", "is@2.0-2.2", "normal.@2.3-2.8");
  const ls = lines(ws, { breakGap: 0.6 });
  assert.deepEqual(ls.map((l) => [l.from, l.to, l.gapBefore]), [[0, 0, 0], [1, 2, 1.6]]);
});

test("span formats start–end", () => {
  assert.equal(span({ start: 1, end: 2.345 }), "1.00–2.35");
});
