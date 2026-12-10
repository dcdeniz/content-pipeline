import assert from "node:assert/strict";
import { test } from "node:test";
import { gateFor, speechKeptRanges, speechRegions } from "../pipeline/lib/speech.mjs";

// 20 ms windows: loud (-25 dB) where `on(t)` is true, else room noise (-58 dB).
const env = (dur, on) => Array.from({ length: Math.round(dur / 0.02) }, (_, i) => ({ t: i * 0.02, db: on(i * 0.02) ? -25 : -58 }));

test("gateFor: gate sits between the noise floor and speech", () => {
  const e = env(10, (t) => t % 2 < 1);
  const g = gateFor(e);
  assert.ok(g.gate > g.floor + 5 && g.gate < g.speech);
});

test("speechRegions: dips shorter than the bridge stay one region", () => {
  const e = env(3, (t) => (t >= 0.5 && t < 1.0) || (t >= 1.1 && t < 1.5));
  assert.equal(speechRegions(e, -40).length, 1);
  assert.equal(speechRegions(e, -40, { bridge: 0.05 }).length, 2);
});

test("speechKeptRanges: a long pause inside a stretched word span is cut", () => {
  // "pick that." with "that." timed 1.0–5.0 but spoken 1.0–1.3; "The" spoken at 5.0.
  const e = env(6, (t) => (t >= 0.5 && t < 1.3) || (t >= 5.0 && t < 5.5));
  const words = [{ text: "pick", start: 0.5, end: 1.0 }, { text: "that.", start: 1.0, end: 5.0 }, { text: "The", start: 5.0, end: 5.5 }];
  const r = speechKeptRanges(words, new Set(), speechRegions(e, -40), 6, { env: e, quietGate: -48 });
  const kept = r.reduce((n, [a, b]) => n + b - a, 0);
  assert.ok(kept < 2, `kept ${kept}s`);
});

test("speechKeptRanges: sound with no word (a breath, a rustle) is dropped", () => {
  const e = env(4, (t) => (t >= 0.5 && t < 1.0) || (t >= 2.0 && t < 2.3));
  const words = [{ text: "hello.", start: 0.5, end: 1.0 }];
  const r = speechKeptRanges(words, new Set(), speechRegions(e, -40), 4, { env: e, quietGate: -48 });
  assert.equal(r.length, 1);
  assert.ok(r[0][1] < 1.5);
});

test("speechKeptRanges: a removed word between kept words is cut out", () => {
  const e = env(3, (t) => t >= 0.5 && t < 2.5);
  const words = [{ text: "we", start: 0.5, end: 0.8 }, { text: "um", start: 0.9, end: 1.4 }, { text: "match", start: 1.5, end: 2.5 }];
  const r = speechKeptRanges(words, new Set([1]), speechRegions(e, -40), 3, { env: e, quietGate: -48 });
  assert.equal(r.length, 2);
  assert.ok(r[0][1] <= 0.9 && r[1][0] >= 1.4);
});
