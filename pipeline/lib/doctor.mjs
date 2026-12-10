// Setup check: every external tool the pipeline needs, where it was found, and how to
// install what is missing. evaluate() is pure (a probe answers the questions); systemProbe()
// asks the real machine.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseFilters, toneMapPlan } from "./tonemap.mjs";

// need: "ingest" (ingest/transcribe/apply stop without it), "build" (build/render need it),
// "hdr" (only HDR footage needs it), "optional" (there is a fallback).
export function evaluate(probe, cfg) {
  const brewOr = (pkg, apt = pkg) => (cfg.platform === "darwin" ? `brew install ${pkg}` : `sudo apt install ${apt}  (or your package manager)`);
  const out = [];
  const add = (id, need, found, detail, install) => out.push({ id, need, ok: !!found, detail: found ? detail ?? found : detail ?? "not found", install: found ? null : install });

  const major = Number(String(cfg.nodeVersion).replace(/^v/, "").split(".")[0]);
  add("node", "ingest", major >= 20 ? cfg.nodeVersion : null, major >= 20 ? cfg.nodeVersion : `${cfg.nodeVersion} (need 20+)`, "install Node 20 or newer (https://nodejs.org)");
  add("ffmpeg", "ingest", probe.onPath("ffmpeg") && "ffmpeg", null, brewOr("ffmpeg"));
  add("ffprobe", "ingest", probe.onPath("ffprobe") && "ffprobe", null, brewOr("ffmpeg"));

  const plan = toneMapPlan({ filters: probe.filters(), platform: cfg.platform, avconvert: probe.onPath("avconvert") });
  add("hdr-tonemap", "hdr", plan.length && plan.map((p) => p.method).join(", "), plan.length ? `tone-mapping with ${plan.map((p) => p.method).join(" > ")}` : "no zscale, libplacebo or avconvert",
    "an ffmpeg built with zscale (libzimg) or libplacebo, e.g. a static build from https://johnvansickle.com/ffmpeg/ (only needed for HDR footage)");

  const parakeet = [cfg.env.HYPERFRAMES_PARAKEET, join(cfg.home, ".venvs", "parakeet", "bin", "parakeet-mlx")].find((p) => p && probe.exists(p)) ?? (probe.onPath("parakeet-mlx") ? "parakeet-mlx" : null);
  add("parakeet-mlx", "optional", parakeet, parakeet ? undefined : "not found: transcription falls back to whisper.cpp (less accurate)",
    "uv venv --python 3.12 ~/.venvs/parakeet && VIRTUAL_ENV=~/.venvs/parakeet uv pip install parakeet-mlx");

  const wcli = cfg.env.CP_WHISPER_CLI ?? "whisper-cli";
  add("whisper-cli", "ingest", (probe.exists(wcli) || probe.onPath(wcli)) && wcli, null, `${brewOr("whisper-cpp", "whisper-cpp")}, or set CP_WHISPER_CLI to its path`);
  add("whisper-model", "ingest", cfg.whisperModel, null,
    "mkdir -p ~/.cache/nd-video && curl -L -o ~/.cache/nd-video/ggml-small.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin  (or set ND_WHISPER_MODEL)");

  const muScripts = ["transcribe.mjs", "transcript-cut.mjs"].map((f) => join(cfg.mediaUse, f));
  add("media-use", "ingest", muScripts.every((p) => probe.exists(p)) && cfg.mediaUse, muScripts.every((p) => probe.exists(p)) ? cfg.mediaUse : `missing ${muScripts.filter((p) => !probe.exists(p)).join(", ")}`,
    "npx hyperframes skills update  (installs media-use into ~/.claude/skills), or set CP_MEDIA_USE to its scripts folder");
  add("media-use-sfx", "build", probe.exists(cfg.sfx) && cfg.sfx, null, "npx hyperframes skills update, or set ND_SKILLS to the folder holding media-use");
  add("hyperframes", "build", probe.exists(cfg.hyperframes) && cfg.hyperframes, null, "npx hyperframes skills update  (installs the HyperFrames skill), or set CP_HYPERFRAMES to plugin-cli.mjs");
  return out;
}

export const failing = (results, needs) => results.filter((r) => !r.ok && needs.includes(r.need));

export function format(results) {
  const width = Math.max(...results.map((r) => r.id.length));
  return results.map((r) => {
    const head = `${r.ok ? "ok  " : r.need === "ingest" ? "FAIL" : "warn"} ${r.id.padEnd(width)}  ${r.detail}${r.ok || r.need === "ingest" ? "" : ` (needed for ${{ optional: "best results", hdr: "HDR footage", build: "build and render" }[r.need]})`}`;
    return r.install ? `${head}\n       install: ${r.install}` : head;
  }).join("\n");
}

export function systemProbe() {
  let filters;
  return {
    onPath: (bin) => spawnSync("sh", ["-c", 'command -v "$0"', bin], { stdio: "ignore" }).status === 0,
    exists: (p) => !!p && existsSync(p),
    filters: () => {
      if (!filters) {
        try { filters = parseFilters(execFileSync("ffmpeg", ["-hide_banner", "-filters"], { stdio: ["ignore", "pipe", "ignore"] }).toString()); } catch { filters = new Set(); }
      }
      return filters;
    },
  };
}

