import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyReplacements, rulesFrom } from "../pipeline/lib/captions.mjs";
import { W } from "./helpers.mjs";

const lexicon = JSON.parse(readFileSync(new URL("../brands/newdryve/lexicon.json", import.meta.url), "utf8"));
const lex = rulesFrom(lexicon);
const texts = (ws) => ws.map((w) => w.text);

test("brand lexicon: 'New Drive' and 'New drive' become one word 'Newdryve'", () => {
  const out = applyReplacements(W("Try@0-0.3", "New@0.4-0.6", "Drive.@0.6-1.0", "new@2-2.2", "drive@2.2-2.5", "today.@2.6-3"), lex);
  assert.deepEqual(texts(out), ["Try", "Newdryve.", "Newdryve", "today."]);
  assert.deepEqual([out[1].start, out[1].end, out[1].replaced], [0.4, 1.0, "New Drive."]);
  assert.deepEqual([out[2].start, out[2].end], [2, 2.5]);
});

test("punctuation around the phrase is kept", () => {
  const out = applyReplacements(W("(new@0-0.2", "drive),@0.2-0.5", "Newdrive?@1-1.3"), lex);
  assert.deepEqual(texts(out), ["(Newdryve),", "Newdryve?"]);
});

test("a three-word phrase merges into one caption word with the full timing", () => {
  const out = applyReplacements(W("a@0-0.1", "draw@0.2-0.4", "carriage@0.4-0.8", "way.@0.8-1.1"), lex);
  assert.deepEqual(out.map((w) => [w.text, w.start, w.end]), [["a", 0, 0.1], ["dual carriageway.", 0.2, 1.1]]);
});

test("punctuation between the words blocks a match", () => {
  const out = applyReplacements(W("Something@0-0.4", "new.@0.5-0.8", "Drive@1-1.3", "safe.@1.4-1.8"), lex);
  assert.deepEqual(texts(out), ["Something", "new.", "Drive", "safe."]);
});

test("partial words are not matched", () => {
  assert.deepEqual(texts(applyReplacements(W("renew@0-0.3", "drives@0.4-0.8"), lex)), ["renew", "drives"]);
});

test("per-video replacements apply on top of the lexicon and override it", () => {
  const rules = rulesFrom(lexicon, [{ from: "new drive", to: "NEWDRYVE" }, { from: "Nudriff", to: "Newdryve" }]);
  const out = applyReplacements(W("Nudriff@0-0.5", "and@0.6-0.8", "New@0.9-1.1", "Drive@1.1-1.4"), rules);
  assert.deepEqual(texts(out), ["Newdryve", "and", "NEWDRYVE"]);
});

test("longer phrases win over shorter ones", () => {
  const rules = rulesFrom({ replace: { drive: "DRIVE", "new drive": "Newdryve" } });
  assert.deepEqual(texts(applyReplacements(W("new@0-0.2", "drive@0.2-0.5", "drive@0.6-0.9"), rules)), ["Newdryve", "DRIVE"]);
});

test("no rules, empty and malformed rules leave words unchanged (as copies)", () => {
  const words = W("hello@0-1");
  const out = applyReplacements(words, rulesFrom(null, [], { replace: { "": "x", y: "" } }));
  assert.deepEqual(out, words);
  assert.notEqual(out[0], words[0]);
});

test("other word fields are kept from the first word", () => {
  const out = applyReplacements([{ text: "new", start: 0, end: 0.2, filled: true }, { text: "drive", start: 0.2, end: 0.4 }], lex);
  assert.equal(out[0].filled, true);
});

test("the lexicon file is a { replace: [{ from, to }] } list, the form build reads", () => {
  assert.ok(Array.isArray(lexicon.replace));
  for (const r of lexicon.replace) assert.ok(typeof r.from === "string" && typeof r.to === "string");
  assert.deepEqual(texts(applyReplacements(W("New@0-0.2", "drive@0.2-0.5"), rulesFrom({ replace: { "new drive": "Newdryve" } }))), ["Newdryve"]);
});
