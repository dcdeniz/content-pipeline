import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_PARAKEET, chooseModels, compareModels, sha256File } from "../pipeline/lib/models.mjs";

const REC = { engine: "parakeet", parakeetModel: "p-v3", whisperModel: { path: "/m/small.bin", sha256: "aaaa" } };

test("sha256File hashes a file, null when missing", () => {
  const dir = mkdtempSync(join(tmpdir(), "cp-models-"));
  try {
    writeFileSync(join(dir, "m.bin"), "abc");
    assert.equal(sha256File(join(dir, "m.bin")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.equal(sha256File(join(dir, "nope.bin")), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("first run: default Parakeet model and the discovered Whisper model", () => {
  const c = chooseModels({ discoveredWhisper: "/m/base.bin" });
  assert.deepEqual(c, { parakeetModel: DEFAULT_PARAKEET, whisperPath: "/m/base.bin", source: { parakeet: "default", whisper: "found" } });
});

test("re-run: the recorded models win over a newly discovered one", () => {
  const c = chooseModels({ recorded: REC, discoveredWhisper: "/m/better.bin" });
  assert.equal(c.parakeetModel, "p-v3");
  assert.equal(c.whisperPath, "/m/small.bin");
  assert.deepEqual(c.source, { parakeet: "job", whisper: "job" });
});

test("flags override the recorded models", () => {
  const c = chooseModels({ recorded: REC, model: "p-v4", whisperModel: "/m/large.bin" });
  assert.deepEqual([c.parakeetModel, c.whisperPath, c.source.parakeet, c.source.whisper], ["p-v4", "/m/large.bin", "flag", "flag"]);
});

test("compareModels: same models, nothing to report", () => {
  assert.deepEqual(compareModels(REC, { engine: "parakeet", parakeetModel: "p-v3", whisperModel: { path: "/m/small.bin", sha256: "aaaa" } }), { errors: [], warnings: [] });
  assert.deepEqual(compareModels(undefined, { parakeetModel: "x", whisperModel: {} }), { errors: [], warnings: [] });
});

test("compareModels: the recorded Whisper file changed or vanished -> error", () => {
  assert.match(compareModels(REC, { parakeetModel: "p-v3", whisperModel: { path: "/m/small.bin", sha256: "bbbb" } }).errors[0], /has changed/);
  assert.match(compareModels(REC, { parakeetModel: "p-v3", whisperModel: { path: "/m/small.bin", sha256: null } }).errors[0], /missing/);
});

test("compareModels: models or engine changed -> warnings", () => {
  const r = compareModels(REC, { engine: "whisper", parakeetModel: "p-v4", whisperModel: { path: "/m/large.bin", sha256: "cccc" } });
  assert.deepEqual(r.errors, []);
  assert.equal(r.warnings.length, 3);
  assert.match(r.warnings.join("\n"), /Whisper model changed: \/m\/small.bin -> \/m\/large.bin/);
  assert.match(r.warnings.join("\n"), /Parakeet model changed: p-v3 -> p-v4/);
  assert.match(r.warnings.join("\n"), /engine changed: parakeet -> whisper/);
});
