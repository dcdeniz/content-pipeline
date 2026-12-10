import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { placeSource, sourcePath } from "../pipeline/lib/source.mjs";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "cp-source-"));
  const src = join(root, "Take.MOV");
  writeFileSync(src, "not really a video");
  const job = join(root, "job");
  mkdirSync(job);
  return { root, src, job, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("same volume: the source is hard-linked, not copied", () => {
  const f = fixture();
  try {
    const r = placeSource(f.src, f.job);
    assert.deepEqual(r, { mode: "link", source: "source.mov" });
    assert.equal(statSync(join(f.job, "source.mov")).ino, statSync(f.src).ino);
    assert.equal(sourcePath(f.job, { source: r.source }), join(f.job, "source.mov"));
  } finally { f.done(); }
});

test("--copy makes a separate copy", () => {
  const f = fixture();
  try {
    const r = placeSource(f.src, f.job, { copy: true });
    assert.equal(r.mode, "copy");
    assert.notEqual(statSync(join(f.job, "source.mov")).ino, statSync(f.src).ino);
    assert.equal(readFileSync(join(f.job, "source.mov"), "utf8"), "not really a video");
  } finally { f.done(); }
});

test("another volume: the original is referenced by absolute path", () => {
  const f = fixture();
  try {
    const exdev = () => { throw Object.assign(new Error("cross-device link"), { code: "EXDEV" }); };
    const r = placeSource(f.src, f.job, { link: exdev });
    assert.deepEqual(r, { mode: "reference", source: f.src, reason: "EXDEV" });
    assert.equal(sourcePath(f.job, { source: r.source }), f.src);
  } finally { f.done(); }
});

test("re-ingesting replaces an existing source link", () => {
  const f = fixture();
  try {
    placeSource(f.src, f.job);
    assert.equal(placeSource(f.src, f.job).mode, "link");
  } finally { f.done(); }
});
