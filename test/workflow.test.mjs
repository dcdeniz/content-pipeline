import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as wf from "../pipeline/lib/workflow.mjs";

const jobDir = () => { const d = mkdtempSync(join(tmpdir(), "cp-wf-")); return d; };

test("steps run in order: a later step refuses and names the missing one", () => {
  const d = jobDir();
  assert.throws(() => wf.requireBefore(d, "apply"), /comes after "Ingest[\s\S]*Next: cp_start/);
  wf.complete(d, "ingest");
  assert.throws(() => wf.requireBefore(d, "apply"), /Next: cp_confirm_cuts/);
  wf.complete(d, "review_cuts");
  assert.doesNotThrow(() => wf.requireBefore(d, "apply"));
});

test("redoing a step clears every later step", () => {
  const d = jobDir();
  for (const s of wf.STEPS) wf.complete(d, s.id);
  assert.equal(wf.nextStep(wf.load(d)), null);
  wf.complete(d, "apply");
  const s = wf.load(d);
  assert.equal(wf.nextStep(s).id, "beats");
  assert.equal(s.steps.render, undefined);
});

test("describe shows the checklist and the next tool", () => {
  const d = jobDir();
  wf.complete(d, "ingest");
  const text = wf.describe(wf.load(d));
  assert.match(text, /✓ 1\. Ingest/);
  assert.match(text, /→ 2\. Review the transcript/);
  assert.match(text, /Next: cp_confirm_cuts/);
});

// The MCP server over stdio: handshake, tool list, and refusal out of order.
function server(dataDir) {
  const p = spawn(process.execPath, [new URL("../mcp/server.mjs", import.meta.url).pathname], { env: { ...process.env, CP_DATA_DIR: dataDir }, stdio: ["pipe", "pipe", "ignore"] });
  let buf = "", id = 0; const w = new Map();
  p.stdout.on("data", (b) => { buf += b; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); w.get(m.id)?.(m); } });
  const rpc = (method, params) => new Promise((r) => { const n = ++id; w.set(n, r); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
  return { rpc, close: () => p.kill() };
}

test("MCP server: handshake, every step tool listed, out-of-order call refused", async () => {
  const data = mkdtempSync(join(tmpdir(), "cp-mcp-"));
  mkdirSync(join(data, "jobs", "demo"), { recursive: true });
  writeFileSync(join(data, "jobs", "demo", "job.json"), JSON.stringify({ slug: "demo", purpose: "test" }));
  const s = server(data);
  try {
    const init = await s.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    assert.equal(init.result.serverInfo.name, "content-pipeline");
    assert.match(init.result.instructions, /seven steps/);
    const names = (await s.rpc("tools/list", {})).result.tools.map((t) => t.name);
    for (const step of wf.STEPS) assert.ok(names.includes(step.tool), `${step.tool} listed`);
    assert.ok(names.includes("cp_review") && names.includes("cp_status"));
    const r = (await s.rpc("tools/call", { name: "cp_apply", arguments: { slug: "demo" } })).result;
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /Next: cp_start/);
    const st = (await s.rpc("tools/call", { name: "cp_status", arguments: { slug: "demo" } })).result;
    assert.match(st.content[0].text, /→ 1\. Ingest/);
    const bad = (await s.rpc("tools/call", { name: "cp_status", arguments: { slug: "../x" } })).result;
    assert.equal(bad.isError, true);
  } finally { s.close(); }
});
