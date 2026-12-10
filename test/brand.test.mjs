import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePalette } from "../pipeline/lib/brandsync.mjs";
import { C, heading, rich, scenes, useBrand, wordmarkHTML, layout, captionsScene } from "../pipeline/lib/scenes.mjs";

test("parsePalette resolves K.* constants and hex literals in LIGHT", () => {
  const src = `const KIT = {\n  PAPER: "#fbfaf6",\n  INK: "#0A3B2C",\n};\nconst K = KIT;\nconst LIGHT = {\n  paper: K.PAPER,\n  ink: K.INK,\n  mint: "#A5F0BC",\n};\n`;
  assert.deepEqual(parsePalette(src), { paper: "#FBFAF6", ink: "#0A3B2C", mint: "#A5F0BC" });
});

test("headings drop a trailing full stop but keep questions", () => {
  assert.equal(heading("Find your **instructor**."), "Find your **instructor**");
  assert.equal(heading("Doesn't click? **Switch.**"), "Doesn't click? **Switch**");
  assert.equal(heading("Scared of driving?"), "Scared of driving?");
});

test("the marked phrase is a mint highlight, never coloured text", () => {
  const html = rich("Nervous is **normal**");
  assert.match(html, new RegExp(`background:${C.mint}`));
  assert.match(html, /white-space:nowrap/);
});

test("wordmark colours only the accent letter hot pink", () => {
  const html = wordmarkHTML(100);
  assert.equal((html.match(new RegExp(C.hotPink, "g")) ?? []).length, 1);
  assert.match(html, /newdr<span[^>]*>y<\/span>ve/);
});

test("useBrand applies the synced palette and font families", () => {
  useBrand({ palette: { ink: "#123456" }, fonts: { display: { family: "Display X" }, text: { family: "Text Y" } } });
  assert.equal(C.ink, "#123456");
  useBrand({ palette: { ink: "#0A3B2C" }, fonts: { display: { family: "Bricolage Grotesque" }, text: { family: "Instrument Sans" } } });
});

// DESIGN.md bans: serif, uppercase tracked labels, gradients, shadows, translucent overlays.
test("no generated scene uses a banned style", () => {
  const L = layout(1080, 1920);
  const t = { enter: 0.4, exit: 3, exitOverlay: 3 };
  const ctx = { screens: { s: { file: "s.png", width: 1170, height: 2532, regions: { r: { x: 10, y: 10, w: 100, h: 40 } } } } };
  const beats = [
    { type: "stat", value: 1200, label: "x", kicker: "A label" },
    { type: "bars", title: "T", bars: [{ label: "a", value: 1 }, { label: "b", value: 2, highlight: true }] },
    { type: "phone", screen: "s", highlight: "r", title: "T", sub: "s" },
    { type: "list", title: "T", items: ["a", "b"] },
    { type: "quote", text: "A **b**." },
    { type: "cta", line: "Go.", sub: "s", button: "Get it" },
    { type: "keyword", text: "Hi" },
    { type: "hook", text: "Scared?", kicker: "k" },
  ];
  const all = beats.map((b, i) => scenes[b.type]({ ...b, id: `b${i}`, start: 0, end: 4 }, L, t, ctx)).join("\n")
    + captionsScene("captions", L, [{ words: [{ text: "hi", start: 0, end: 0.5 }], start: 0, end: 1 }]);
  for (const bad of [/gradient\(/i, /box-shadow/i, /text-shadow/i, /rgba\(/i, /text-transform:\s*uppercase/i, /letter-spacing:\s*0\.1/i, /italic/i, /Instrument Serif/i]) {
    assert.doesNotMatch(all, bad, `banned style ${bad}`);
  }
});
