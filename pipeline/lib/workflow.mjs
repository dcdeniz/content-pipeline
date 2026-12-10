// The fixed edit sequence. Every video goes through the same seven steps, in order.
// Redoing a step clears every step after it (a new cut means new beat times, a new build
// needs a new review). State lives in jobs/<slug>/workflow.json.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const STEPS = [
  { id: "ingest", tool: "cp_start", title: "Ingest and transcribe the take" },
  { id: "review_cuts", tool: "cp_confirm_cuts", title: "Review the transcript and confirm the cuts" },
  { id: "apply", tool: "cp_apply", title: "Cut to speech only, conform, loudness, face track" },
  { id: "beats", tool: "cp_set_beats", title: "Plan the graphics (beats) against the edited script" },
  { id: "build", tool: "cp_build", title: "Build the video project and pass every check" },
  { id: "review", tool: "cp_approve", title: "Look at every beat (cp_review) and approve it" },
  { id: "render", tool: "cp_render", title: "Render and verify the file" },
];

export const GUIDE = {
  ingest: "Call cp_start with the video path and a one-sentence purpose (optionally a music track).",
  review_cuts:
    "Call cp_transcript and read every line. Note flubbed takes, restarts and false starts (the scripts already cut fillers, repeats and silence). " +
    "Then call cp_confirm_cuts with manual: [{ text: <exact words as printed>, at: <start seconds>, reason }]. Call it even when there is nothing to add.",
  apply: "Call cp_apply. It cuts every pause and breath (only speech is kept), conforms the video, sets loudness and tracks the face.",
  beats:
    "Call cp_script for the edited transcript with times, and cp_screens for the brand's real app screens. Then call cp_set_beats with the plan: " +
    "a hook, one stage beat (stat, bars, list, quote, phone, cta) every 6–10 s landing on the words that say it, keyword pills between, and a cta at the end. " +
    "Mark the one key phrase per graphic with **double asterisks**.",
  build: "Call cp_build. Fix anything it reports by changing the plan (cp_set_beats) and building again.",
  review:
    "Call cp_review. It returns frames from the middle of every beat. Check that the text is inside the frame, captions don't cover the face, the screen and highlight match the line, and nothing is clipped. " +
    "If something is wrong, fix the plan with cp_set_beats, then call cp_build and cp_review again. When every frame is right, call cp_approve.",
  render: "Call cp_render. It renders the delivery file and verifies its length, loudness and that no pause over 0.7 s is left.",
};

const file = (dir) => join(dir, "workflow.json");

export function load(dir) {
  const s = existsSync(file(dir)) ? JSON.parse(readFileSync(file(dir), "utf8")) : {};
  s.steps ??= {};
  return s;
}

function save(dir, s) { writeFileSync(file(dir), JSON.stringify(s, null, 2) + "\n"); }

export const indexOf = (id) => {
  const i = STEPS.findIndex((x) => x.id === id);
  if (i < 0) throw new Error(`unknown step ${id}`);
  return i;
};

export function nextStep(s) {
  return STEPS.find((x) => !s.steps[x.id]?.done) ?? null;
}

// Throws unless every step before `id` is done.
export function requireBefore(dir, id) {
  const s = load(dir);
  const missing = STEPS.slice(0, indexOf(id)).filter((x) => !s.steps[x.id]?.done);
  if (missing.length) {
    const n = missing[0];
    throw new Error(`Not yet: "${STEPS[indexOf(id)].title}" comes after "${n.title}". Next: ${n.tool}. ${GUIDE[n.id]}`);
  }
  return s;
}

// Marks a step done and clears every later step.
export function complete(dir, id, info = {}) {
  const s = load(dir);
  const i = indexOf(id);
  s.steps[id] = { done: true, at: new Date().toISOString(), ...info };
  for (const later of STEPS.slice(i + 1)) delete s.steps[later.id];
  save(dir, s);
  return s;
}

export function setNote(dir, key, value) {
  const s = load(dir);
  s[key] = value;
  save(dir, s);
}

export function describe(s) {
  const n = nextStep(s);
  const lines = STEPS.map((x, i) => `${s.steps[x.id]?.done ? "✓" : n?.id === x.id ? "→" : " "} ${i + 1}. ${x.title}${s.steps[x.id]?.done ? "" : ` (${x.tool})`}`);
  lines.push("");
  lines.push(n ? `Next: ${n.tool}. ${GUIDE[n.id]}` : "All steps done. The video is rendered.");
  return lines.join("\n");
}

export const nextLine = (s) => {
  const n = nextStep(s);
  return n ? `\n\nNext step: ${n.tool}. ${GUIDE[n.id]}` : "\n\nAll seven steps are done.";
};
