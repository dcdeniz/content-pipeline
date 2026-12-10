// HDR (HLG / PQ) -> SDR BT.709 tone-mapping plan. Pure: capabilities in, ordered methods out.
// Preference: ffmpeg zscale, ffmpeg libplacebo, then macOS avconvert.

export const HDR_TRANSFERS = new Set(["arib-std-b67", "smpte2084"]);
export const isHDR = (transfer) => HDR_TRANSFERS.has(transfer);

// Fit inside 1920x1920 (1080p either way round), like avconvert's Preset1920x1080.
const FIT = "scale=1920:1920:force_original_aspect_ratio=decrease:force_divisible_by=2";
export const ZSCALE_CHAIN = `${FIT},zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p`;
export const LIBPLACEBO_CHAIN = `${FIT},libplacebo=tonemapping=hable:colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv:format=yuv420p`;

// Filter names from `ffmpeg -hide_banner -filters`.
export function parseFilters(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/^\s*[A-Z.|]{2,3}\s+(\S+)\s+\S*->\S*/gm)) out.add(m[1]);
  return out;
}

// Ordered methods to try: [{ method, chain? }]. Empty when nothing can tone-map here.
export function toneMapPlan({ filters = new Set(), platform = process.platform, avconvert = false } = {}) {
  const plan = [];
  if (filters.has("zscale") && filters.has("tonemap")) plan.push({ method: "zscale", chain: ZSCALE_CHAIN });
  if (filters.has("libplacebo")) plan.push({ method: "libplacebo", chain: LIBPLACEBO_CHAIN });
  if (platform === "darwin" && avconvert) plan.push({ method: "avconvert" });
  return plan;
}

export const NO_TONEMAP_HELP =
  "HDR footage needs tone-mapping to SDR, and nothing here can do it. Install an ffmpeg built with zscale (libzimg) or libplacebo " +
  "(e.g. a static build from https://johnvansickle.com/ffmpeg/ or https://www.gyan.dev/ffmpeg/builds/, or a distro ffmpeg with libzimg), " +
  "or run ingest on macOS, where avconvert is used.";

// Command [bin, args] for one plan step.
export function toneMapCommand(step, input, output) {
  if (step.method === "avconvert") return ["avconvert", ["--preset", "Preset1920x1080", "--source", input, "--output", output, "--replace"]];
  return ["ffmpeg", [
    "-y", "-loglevel", "error", "-i", input, "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", step.chain,
    "-c:v", "libx264", "-preset", "fast", "-crf", "16",
    "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
    "-c:a", "copy", output,
  ]];
}
