// Two-pass EBU R128 loudness normalisation with ffmpeg loudnorm. Pure: builds filters and
// parses loudnorm's JSON report; the caller runs ffmpeg.

export const TARGET = { I: -16, TP: -1.5, LRA: 11 };

// First pass: measure only.
export const measureFilter = (t = TARGET) => `loudnorm=I=${t.I}:TP=${t.TP}:LRA=${t.LRA}:print_format=json`;

// Second pass: apply the measured values with linear=true. The LRA target is raised to the
// measured range so a wide-range take does not force loudnorm out of linear mode on that alone.
export function applyFilter(m, t = TARGET) {
  const lra = Math.min(50, Math.max(t.LRA, Math.ceil(m.input_lra * 10) / 10));
  return [
    `loudnorm=I=${t.I}:TP=${t.TP}:LRA=${lra}`,
    `measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}`,
    `offset=${m.target_offset}:linear=true:print_format=json`,
  ].join(":");
}

// The last JSON block loudnorm prints to stderr, numbers as numbers.
export function parseLoudnorm(stderr) {
  const text = String(stderr);
  const end = text.lastIndexOf("}");
  const start = text.lastIndexOf("{", end);
  if (start < 0 || end < 0) throw new Error("no loudnorm report in ffmpeg output");
  const raw = JSON.parse(text.slice(start, end + 1));
  const out = {};
  for (const [k, v] of Object.entries(raw)) out[k] = k === "normalization_type" ? v : Number(v);
  for (const k of ["input_i", "input_tp", "input_lra", "input_thresh", "target_offset"]) {
    if (!Number.isFinite(out[k])) throw new Error(`loudnorm report has no usable ${k} (${raw[k]}); is the audio silent?`);
  }
  return out;
}

// One line for the log: "-16.0 LUFS, -1.6 dBTP, LRA 3.9 LU".
export const describe = (m) => `${m.input_i.toFixed(1)} LUFS, ${m.input_tp.toFixed(1)} dBTP, LRA ${m.input_lra.toFixed(1)} LU`;

// Whether a measured output is on target (within `tol` LU, true peak not above the ceiling).
export const onTarget = (m, t = TARGET, tol = 0.5) => Math.abs(m.input_i - t.I) <= tol && m.input_tp <= t.TP + 0.1;
