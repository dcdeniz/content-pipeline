// Pin the ASR models a job was transcribed with, so a re-run gives the same words.
//
// job.json -> asr: { engine, parakeetModel, whisperModel: { path, sha256 } }
import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync, readSync } from "node:fs";

export const DEFAULT_PARAKEET = "mlx-community/parakeet-tdt-0.6b-v3";

export function sha256File(path) {
  if (!path || !existsSync(path)) return null;
  const h = createHash("sha256");
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.allocUnsafe(1 << 22);
    let n;
    while ((n = readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally { closeSync(fd); }
  return h.digest("hex");
}

// Which models to use: a flag wins, then what the job recorded, then the default / discovered one.
// { parakeetModel, whisperPath, source: { parakeet, whisper } }
export function chooseModels({ recorded, model, whisperModel, discoveredWhisper } = {}) {
  const parakeetModel = model ?? recorded?.parakeetModel ?? DEFAULT_PARAKEET;
  const whisperPath = whisperModel ?? recorded?.whisperModel?.path ?? discoveredWhisper ?? null;
  return {
    parakeetModel,
    whisperPath,
    source: {
      parakeet: model ? "flag" : recorded?.parakeetModel ? "job" : "default",
      whisper: whisperModel ? "flag" : recorded?.whisperModel?.path ? "job" : discoveredWhisper ? "found" : "none",
    },
  };
}

// Compare what a job recorded with what this run uses. Errors stop the run (the recorded model
// is gone or its file changed); warnings are reported (a model or engine changed on purpose or
// by fallback). `actual` = { engine?, parakeetModel, whisperModel: { path, sha256 } }.
export function compareModels(recorded, actual) {
  const errors = [], warnings = [];
  if (!recorded) return { errors, warnings };
  const rw = recorded.whisperModel, aw = actual.whisperModel ?? {};
  if (rw?.path && aw.path === rw.path) {
    if (!aw.sha256) errors.push(`the recorded Whisper model ${rw.path} is missing`);
    else if (rw.sha256 && aw.sha256 !== rw.sha256) errors.push(`the Whisper model ${rw.path} has changed (sha256 ${short(rw.sha256)} -> ${short(aw.sha256)})`);
  } else if ((rw?.path ?? null) !== (aw.path ?? null)) {
    warnings.push(`Whisper model changed: ${rw?.path ?? "none"} -> ${aw.path ?? "none"}`);
  }
  if (recorded.parakeetModel && actual.parakeetModel && recorded.parakeetModel !== actual.parakeetModel) {
    warnings.push(`Parakeet model changed: ${recorded.parakeetModel} -> ${actual.parakeetModel}`);
  }
  if (recorded.engine && actual.engine && recorded.engine !== actual.engine) {
    warnings.push(`ASR engine changed: ${recorded.engine} -> ${actual.engine}${actual.engine === "whisper" ? " (is parakeet-mlx still installed?)" : ""}`);
  }
  return { errors, warnings };
}

const short = (h) => String(h).slice(0, 12);
