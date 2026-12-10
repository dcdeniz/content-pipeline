import { test } from "node:test";
import assert from "node:assert/strict";
import { contentWords, purposeCheck, stem } from "../pipeline/lib/purpose.mjs";
import { sentence } from "./helpers.mjs";

const SAID = sentence("Nervous about driving? That's normal. We match nervous learners with calm instructors who teach at your pace on quiet roads. Everyone's unique.");

test("stem folds plurals and verb endings", () => {
  assert.equal(stem("instructors"), "instructor");
  assert.equal(stem("driving"), "driv");
  assert.equal(stem("Learner's"), "learner");
  assert.equal(stem("cancellations"), "cancellation");
});

test("contentWords drops stop words, numbers and duplicates", () => {
  assert.deepEqual(contentWords("How much do instructors lose a year on cancellations? 2 instructors."), ["instructor", "lose", "cancellation"]);
});

test("a matching purpose passes", () => {
  const r = purposeCheck("Nervous about driving? Here's why that's fine.", SAID);
  assert.equal(r.ok, true);
  assert.deepEqual(r.found, ["nervous", "driv"]);
});

test("the example purpose about cancellations is flagged", () => {
  const r = purposeCheck("How much do instructors lose a year on cancellations?", SAID);
  assert.equal(r.ok, false);
  assert.deepEqual(r.found, ["instructor"]);
  assert.deepEqual(r.missing, ["lose", "cancellation"]);
});

test("related word forms count (nervous / nervously, learn / learners)", () => {
  assert.equal(purposeCheck("Learners nervously drive", sentence("learner nervous driver")).ok, true);
});

test("a purpose with no content words is not ok", () => {
  assert.equal(purposeCheck("How do you do it?", SAID).ok, false);
});
