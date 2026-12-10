import { test } from "node:test";
import assert from "node:assert/strict";
import { TARGET, applyFilter, describe, measureFilter, onTarget, parseLoudnorm } from "../pipeline/lib/loudness.mjs";

const STDERR = `Stream mapping: ...
[Parsed_loudnorm_1 @ 0xbdf055c80]
{
	"input_i" : "-20.09",
	"input_tp" : "-2.40",
	"input_lra" : "3.80",
	"input_thresh" : "-30.37",
	"output_i" : "-16.44",
	"output_tp" : "-1.50",
	"output_lra" : "3.90",
	"output_thresh" : "-26.75",
	"normalization_type" : "dynamic",
	"target_offset" : "0.44"
}
[out#0/null @ 0x1] video:0KiB audio:4754KiB`;

test("parseLoudnorm reads the report as numbers", () => {
  const m = parseLoudnorm(STDERR);
  assert.deepEqual([m.input_i, m.input_tp, m.input_lra, m.input_thresh, m.target_offset, m.normalization_type], [-20.09, -2.4, 3.8, -30.37, 0.44, "dynamic"]);
});

test("parseLoudnorm rejects missing or unusable reports", () => {
  assert.throws(() => parseLoudnorm("no json here"), /no loudnorm report/);
  assert.throws(() => parseLoudnorm(STDERR.replace('"-20.09"', '"-inf"')), /input_i/);
});

test("measureFilter targets -16 LUFS / -1.5 dBTP", () => {
  assert.equal(measureFilter(), "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json");
});

test("applyFilter passes the measured values with linear=true", () => {
  const f = applyFilter(parseLoudnorm(STDERR));
  assert.equal(f, "loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=-20.09:measured_TP=-2.4:measured_LRA=3.8:measured_thresh=-30.37:offset=0.44:linear=true:print_format=json");
});

test("applyFilter raises the LRA target to a wider measured range", () => {
  const m = { ...parseLoudnorm(STDERR), input_lra: 14.23 };
  assert.match(applyFilter(m), /^loudnorm=I=-16:TP=-1.5:LRA=14.3:/);
});

test("onTarget and describe", () => {
  assert.equal(onTarget({ input_i: -16.2, input_tp: -1.6 }), true);
  assert.equal(onTarget({ input_i: -16.9, input_tp: -1.6 }), false);
  assert.equal(onTarget({ input_i: -16, input_tp: -0.5 }), false);
  assert.equal(describe({ input_i: -16.04, input_tp: -1.62, input_lra: 3.9 }), "-16.0 LUFS, -1.6 dBTP, LRA 3.9 LU");
  assert.equal(TARGET.I, -16);
});
