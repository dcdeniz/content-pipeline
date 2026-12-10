// Put the source video into a job without copying gigabytes: hard-link it when it is on the
// same volume, otherwise reference it by absolute path. `copy: true` makes a real copy.
import { copyFileSync, existsSync, linkSync, rmSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";

// Returns { mode: "link" | "copy" | "reference", source } where `source` is what job.json stores:
// a file name inside the job folder, or the original's absolute path.
export function placeSource(src, dir, { copy = false, link = linkSync } = {}) {
  const abs = resolve(src);
  const name = `source${extname(src).toLowerCase() || ".mp4"}`;
  const dest = join(dir, name);
  if (existsSync(dest)) rmSync(dest);
  if (copy) { copyFileSync(abs, dest); return { mode: "copy", source: name }; }
  try {
    link(abs, dest);
    return { mode: "link", source: name };
  } catch (e) {
    // EXDEV (another volume), EPERM/ENOTSUP (file system without hard links): read it in place.
    return { mode: "reference", source: abs, reason: e.code ?? e.message };
  }
}

// Absolute path of a job's source (job.source is relative to the job folder, or absolute).
export const sourcePath = (dir, job) => resolve(dir, job.source);

export const describeSource = ({ mode, source }) =>
  mode === "reference" ? `referencing ${source} (not copied; keep it in place)` : `${mode === "link" ? "hard-linked" : "copied"} as ${basename(source)}`;
