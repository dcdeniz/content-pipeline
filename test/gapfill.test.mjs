import { test } from "node:test";
import assert from "node:assert/strict";
import { dropAnnotations, emptyRegions, mergeWords, parseRegions, parseSilences, snapToAudio, whisperWords } from "../pipeline/lib/gapfill.mjs";
import { W } from "./helpers.mjs";

const texts = (ws) => ws.map((w) => w.text);

test("dropAnnotations: (door opens) across two one-word segments", () => {
  assert.deepEqual(texts(dropAnnotations(W("(door@0-0.2", "opens)@0.2-0.4", "Even@0.5-0.7", "the@0.7-0.8", "car.@0.8-1.1"))), ["Even", "the", "car."]);
});

test("dropAnnotations: [MUSIC] whole or split over segments", () => {
  assert.deepEqual(texts(dropAnnotations(W("[MUSIC]@0-1", "Hi.@1-1.3"))), ["Hi."]);
  assert.deepEqual(texts(dropAnnotations(W("[@0-0.1", "MUSIC@0.1-0.5", "PLAYING]@0.5-1", "Hi.@1-1.3"))), ["Hi."]);
  assert.deepEqual(texts(dropAnnotations(W("*laughs*@0-0.4", "Yes.@0.5-0.8"))), ["Yes."]);
});

test("dropAnnotations: ordinary words are kept", () => {
  assert.deepEqual(texts(dropAnnotations(W("You'll@0-0.2", "be@0.2-0.3", "fine.@0.3-0.6"))), ["You'll", "be", "fine."]);
});

const LOG = `Input #0, wav
  Duration: 00:00:10.00, start: 0.000000, bitrate: 256 kb/s
[silencedetect @ 0x1] silence_start: 0
[silencedetect @ 0x1] silence_end: 1.5 | silence_duration: 1.5
[silencedetect @ 0x1] silence_start: 4.2
[silencedetect @ 0x1] silence_end: 6 | silence_duration: 1.8
[silencedetect @ 0x1] silence_start: 9.5
`;

test("parseRegions: audible regions between silences, to the end of the file", () => {
  assert.deepEqual(parseRegions(LOG), [[1.5, 4.2], [6, 9.5]]);
});

test("parseSilences: silence intervals, open-ended at the end", () => {
  assert.deepEqual(parseSilences(LOG), [[0, 1.5], [4.2, 6], [9.5, Infinity]]);
});

test("emptyRegions: only long audible regions with no words", () => {
  const regions = [[1, 2], [3, 3.3], [5, 6], [8, 9]];
  assert.deepEqual(emptyRegions(regions, W("hi@1.1-1.5", "there@8.5-8.8")), [[5, 6]]);
});

test("whisperWords: timed on the source, limited to the gap, no overlaps, no annotations", () => {
  const json = { transcription: [
    { text: " before", offsets: { from: 0, to: 200 } },
    { text: " (door", offsets: { from: 250, to: 400 } },
    { text: " opens)", offsets: { from: 400, to: 500 } },
    { text: " Even", offsets: { from: 600, to: 800 } },
    { text: " the", offsets: { from: 800, to: 900 } },
    { text: " car.", offsets: { from: 900, to: 1300 } },
    { text: " ", offsets: { from: 1300, to: 1400 } },
  ] };
  const existing = W("before@9.0-10.15");
  const ws = whisperWords(json, 10, [10.25, 11.2], existing);
  assert.deepEqual(ws.map((w) => [w.text, w.start, w.end]), [["Even", 10.6, 10.8], ["the", 10.8, 10.9], ["car.", 10.9, 11.3]]);
});

test("mergeWords: gap-fill words are marked and merged in time order", () => {
  const out = mergeWords(W("a@0-1", "c@3-4"), W("b@1.5-2"));
  assert.deepEqual(texts(out), ["a", "b", "c"]);
  assert.equal(out[1].filled, true);
  assert.equal(out[0].filled, undefined);
});

test("snapToAudio: a long trailing silence is trimmed with a margin", () => {
  const [w] = snapToAudio(W("is.@25.1-30.2"), [[25.5, 30.2]]);
  assert.deepEqual([w.start, w.end, w.snapped], [25.1, 25.56, true]);
});

test("snapToAudio: a long leading silence is trimmed with a margin", () => {
  const [w] = snapToAudio(W("learner,@0.5-4.1"), [[0.4, 3.5]]);
  assert.deepEqual([w.start, w.end, w.snapped], [3.44, 4.1, true]);
});

test("snapToAudio: short silences at the edges are left alone", () => {
  const words = W("do@1-1.4", "you@1.5-2");
  const out = snapToAudio(words, [[1.2, 1.4], [1.45, 1.6]]);
  assert.equal(out[0], words[0]);
  assert.equal(out[1], words[1]);
});

test("snapToAudio: a word is never shorter than minWord", () => {
  const [w] = snapToAudio(W("ok@1-2"), [[1.04, 2]]);
  assert.ok(w.end - w.start >= 0.12 - 1e-9);
});
