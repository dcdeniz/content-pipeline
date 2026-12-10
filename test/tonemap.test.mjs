import { test } from "node:test";
import assert from "node:assert/strict";
import { LIBPLACEBO_CHAIN, ZSCALE_CHAIN, isHDR, parseFilters, toneMapCommand, toneMapPlan } from "../pipeline/lib/tonemap.mjs";

const LIST = `Filters:
  T.. = Timeline support
  | = Source or sink filter
  ------
 .. scale             V->V       Scale the input video size and/or convert the image format.
 .S tonemap           V->V       Conversion to/from different dynamic ranges.
 TS zscale            V->V       Apply resizing, colorspace and bit depth conversion.
 .. libplacebo        N->V       Apply various GPU filters from libplacebo
 .. color             |->V       Provide an uniformly colored input.
 TS aap               AA->A      Apply Affine Projection algorithm.`;

test("parseFilters reads filter names", () => {
  const f = parseFilters(LIST);
  for (const n of ["scale", "tonemap", "zscale", "libplacebo", "color", "aap"]) assert.ok(f.has(n), n);
  assert.ok(!f.has("Filters:") && !f.has("="));
});

test("isHDR: HLG and PQ only", () => {
  assert.ok(isHDR("arib-std-b67") && isHDR("smpte2084"));
  assert.ok(!isHDR("bt709") && !isHDR(null));
});

test("zscale first, then libplacebo, then avconvert on macOS", () => {
  const plan = toneMapPlan({ filters: parseFilters(LIST), platform: "darwin", avconvert: true });
  assert.deepEqual(plan.map((p) => p.method), ["zscale", "libplacebo", "avconvert"]);
  assert.equal(plan[0].chain, ZSCALE_CHAIN);
  assert.match(ZSCALE_CHAIN, /zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p$/);
});

test("this Mac's ffmpeg (tonemap but no zscale) falls back to avconvert", () => {
  const plan = toneMapPlan({ filters: new Set(["scale", "tonemap"]), platform: "darwin", avconvert: true });
  assert.deepEqual(plan.map((p) => p.method), ["avconvert"]);
});

test("Linux with libplacebo only", () => {
  assert.deepEqual(toneMapPlan({ filters: new Set(["libplacebo"]), platform: "linux" }).map((p) => p.method), ["libplacebo"]);
});

test("nothing available -> empty plan (ingest fails with a clear message)", () => {
  assert.deepEqual(toneMapPlan({ filters: new Set(["tonemap"]), platform: "linux", avconvert: false }), []);
  assert.deepEqual(toneMapPlan({ filters: new Set(), platform: "darwin", avconvert: false }), []);
});

test("toneMapCommand builds ffmpeg and avconvert invocations", () => {
  const [bin, args] = toneMapCommand({ method: "libplacebo", chain: LIBPLACEBO_CHAIN }, "in.mov", "out.mov");
  assert.equal(bin, "ffmpeg");
  assert.equal(args[args.indexOf("-vf") + 1], LIBPLACEBO_CHAIN);
  assert.equal(args.at(-1), "out.mov");
  assert.deepEqual(toneMapCommand({ method: "avconvert" }, "in.mov", "out.mov"), ["avconvert", ["--preset", "Preset1920x1080", "--source", "in.mov", "--output", "out.mov", "--replace"]]);
});
