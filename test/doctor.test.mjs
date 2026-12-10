import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, failing, format } from "../pipeline/lib/doctor.mjs";

const CFG = {
  platform: "darwin", nodeVersion: "v22.1.0", home: "/h", env: {},
  whisperModel: "/h/.cache/nd-video/ggml-small.en.bin",
  mediaUse: "/h/.claude/skills/media-use/scripts", sfx: "/h/.claude/skills/media-use/audio/assets/sfx",
  hyperframes: "/h/.claude/skills/hyperframes/scripts/plugin-cli.mjs",
};
const ALL_FILES = new Set(["/h/.venvs/parakeet/bin/parakeet-mlx", `${CFG.mediaUse}/transcribe.mjs`, `${CFG.mediaUse}/transcript-cut.mjs`, CFG.sfx, CFG.hyperframes]);
const probe = ({ bins = ["ffmpeg", "ffprobe", "avconvert", "whisper-cli"], files = ALL_FILES, filters = ["tonemap", "scale"] } = {}) => ({
  onPath: (b) => bins.includes(b), exists: (p) => files.has(p), filters: () => new Set(filters),
});
const byId = (rs) => Object.fromEntries(rs.map((r) => [r.id, r]));

test("a complete setup passes every check", () => {
  const rs = evaluate(probe(), CFG);
  assert.deepEqual(rs.filter((r) => !r.ok), []);
  assert.equal(byId(rs)["hdr-tonemap"].detail, "tone-mapping with avconvert");
  assert.equal(byId(rs)["parakeet-mlx"].detail, "/h/.venvs/parakeet/bin/parakeet-mlx");
});

test("missing ingest tools fail with install lines", () => {
  const rs = evaluate(probe({ bins: ["ffprobe"], files: new Set() }), { ...CFG, whisperModel: null });
  const bad = failing(rs, ["ingest"]).map((r) => r.id);
  assert.deepEqual(bad, ["ffmpeg", "whisper-cli", "whisper-model", "media-use"]);
  for (const r of failing(rs, ["ingest"])) assert.ok(r.install, r.id);
  assert.match(byId(rs).ffmpeg.install, /brew install ffmpeg/);
  assert.match(byId(rs)["whisper-model"].install, /ggml-small\.en\.bin/);
});

test("build-only, HDR-only and optional tools only warn", () => {
  const rs = evaluate(probe({ bins: ["ffmpeg", "ffprobe", "whisper-cli"], files: new Set([`${CFG.mediaUse}/transcribe.mjs`, `${CFG.mediaUse}/transcript-cut.mjs`]) }), { ...CFG, platform: "linux" });
  assert.deepEqual(failing(rs, ["ingest"]), []);
  assert.deepEqual(rs.filter((r) => !r.ok).map((r) => [r.id, r.need]), [["hdr-tonemap", "hdr"], ["parakeet-mlx", "optional"], ["media-use-sfx", "build"], ["hyperframes", "build"]]);
  assert.equal(byId(rs).ffmpeg.install, null);
});

test("zscale in ffmpeg satisfies HDR on Linux; old Node fails", () => {
  const rs = byId(evaluate(probe({ filters: ["zscale", "tonemap"] }), { ...CFG, platform: "linux", nodeVersion: "v18.19.0" }));
  assert.equal(rs["hdr-tonemap"].ok, true);
  assert.equal(rs.node.ok, false);
});

test("configured paths are honoured", () => {
  const rs = byId(evaluate(probe({ bins: ["ffmpeg", "ffprobe"], files: new Set([...ALL_FILES, "/opt/w/whisper-cli"]) }), { ...CFG, env: { CP_WHISPER_CLI: "/opt/w/whisper-cli" } }));
  assert.equal(rs["whisper-cli"].detail, "/opt/w/whisper-cli");
});

test("format marks ok, FAIL and warn lines", () => {
  const text = format(evaluate(probe({ bins: ["ffprobe", "whisper-cli"], files: new Set() }), CFG));
  assert.match(text, /^ok +node/m);
  assert.match(text, /^FAIL ffmpeg/m);
  assert.match(text, /^warn hyperframes .*\(needed for build and render\)/m);
  assert.match(text, /install: brew install ffmpeg/);
});
