// Adaptive silence gate: measure the recording's noise floor and speech level on 50 ms
// windows, then put the gate a fixed margin above the floor (and safely below speech).
import { execFileSync } from "node:child_process";

export const DEFAULT_GATE = -38;

// Level in dBFS of each `win`-second window of 16-bit mono samples (silence -> -100).
// mode "peak" (default) is the loudest sample, which is what ffmpeg silencedetect compares
// with its threshold; "rms" is the window's RMS.
export function windowLevels(samples, rate, { win = 0.05, mode = "peak" } = {}) {
  const n = Math.max(1, Math.round(rate * win));
  const out = [];
  for (let i = 0; i + n <= samples.length; i += n) {
    let acc = 0;
    if (mode === "rms") { for (let k = i; k < i + n; k++) { const x = samples[k] / 32768; acc += x * x; } acc = Math.sqrt(acc / n); }
    else { for (let k = i; k < i + n; k++) acc = Math.max(acc, Math.abs(samples[k])); acc /= 32768; }
    out.push(acc > 0 ? Math.max(-100, 20 * Math.log10(acc)) : -100);
  }
  return out;
}

export function percentile(values, p) {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))));
  return s[idx];
}

// { noiseFloor, speechLevel, gate } in dBFS, from per-window peak levels. Floor = 10th
// percentile, speech = 95th. Gate = floor + margin, but at least `headroom` dB below speech
// (midway between the two when they are closer than that), clamped to [min, max].
export function chooseGate(levels, { margin = 6, headroom = 25, min = -60, max = -25 } = {}) {
  const r1 = (x) => Math.round(x * 10) / 10;
  if (levels.length < 10) return { noiseFloor: null, speechLevel: null, gate: DEFAULT_GATE, fallback: "too little audio to measure" };
  const noiseFloor = percentile(levels, 10), speechLevel = percentile(levels, 95);
  let gate = noiseFloor + margin;
  if (gate > speechLevel - headroom) gate = Math.max(noiseFloor + margin / 2, (noiseFloor + speechLevel) / 2);
  gate = Math.min(max, Math.max(min, gate));
  return { noiseFloor: r1(noiseFloor), speechLevel: r1(speechLevel), gate: r1(gate) };
}

// Decode the first audio track to 16 kHz mono and measure it. Falls back to the fixed gate.
export function measureGate(file, opts) {
  try {
    const buf = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], { maxBuffer: 1 << 30 });
    const samples = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2));
    return chooseGate(windowLevels(samples, 16000), opts);
  } catch (e) {
    return { noiseFloor: null, speechLevel: null, gate: DEFAULT_GATE, fallback: e.message.split("\n")[0] };
  }
}
