import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_GATE, chooseGate, percentile, windowLevels } from "../pipeline/lib/noise.mjs";

// Deterministic pseudo-noise at a given dBFS RMS, and a sine "voice" at a given level.
function signal(parts, rate = 16000) {
  let seed = 1;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  const out = [];
  for (const [secs, noiseDb, toneDb] of parts) {
    const na = 10 ** (noiseDb / 20) * Math.sqrt(3), ta = toneDb == null ? 0 : 10 ** (toneDb / 20) * Math.SQRT2;
    for (let i = 0; i < secs * rate; i++) out.push(Math.round(32767 * (na * rnd() + ta * Math.sin((2 * Math.PI * 180 * i) / rate))));
  }
  return Int16Array.from(out);
}

test("windowLevels: peak (default) and RMS in dBFS; digital silence is -100", () => {
  const sig = signal([[1, -100, -20]]);
  const rms = windowLevels(sig, 16000, { mode: "rms" });
  const peak = windowLevels(sig, 16000);
  assert.equal(rms.length, 20);
  assert.ok(Math.abs(rms[5] + 20) < 0.5, `rms ${rms[5]}`);
  assert.ok(Math.abs(peak[5] + 17) < 0.5, `peak ${peak[5]}`); // a sine peaks 3 dB over its RMS
  assert.deepEqual(windowLevels(new Int16Array(1600), 16000), [-100, -100]);
});

test("percentile", () => {
  assert.equal(percentile([5, 1, 3, 2, 4], 0), 1);
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
  assert.equal(percentile([5, 1, 3, 2, 4], 100), 5);
});

test("quiet room: gate sits 6 dB above the noise floor's peaks", () => {
  const g = chooseGate(windowLevels(signal([[2, -60], [3, -60, -18], [2, -60]]), 16000));
  assert.ok(g.noiseFloor > -60 && g.noiseFloor < -50, `floor ${g.noiseFloor}`);
  assert.ok(Math.abs(g.speechLevel + 15) < 2, `speech ${g.speechLevel}`);
  assert.ok(Math.abs(g.gate - (g.noiseFloor + 6)) < 0.11, `gate ${g.gate}`);
});

test("noisy room: the gate stays between the floor and speech", () => {
  const g = chooseGate(windowLevels(signal([[2, -40], [3, -40, -22], [2, -40]]), 16000));
  assert.ok(g.gate < g.speechLevel - 3 && g.gate > g.noiseFloor, JSON.stringify(g));
});

test("digital silence between words: gate clamped to -60", () => {
  assert.equal(chooseGate(windowLevels(signal([[2, -100], [2, -100, -20], [2, -100]]), 16000)).gate, -60);
});

test("very loud floor: gate clamped to -25", () => {
  assert.equal(chooseGate(windowLevels(signal([[2, -12], [2, -12, -3]]), 16000)).gate, -25);
});

test("too little audio falls back to the fixed gate", () => {
  assert.equal(chooseGate([-30, -40]).gate, DEFAULT_GATE);
});
