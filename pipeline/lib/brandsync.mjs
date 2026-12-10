// Build brands/<name>/ from the app repo's *remote* design source, never a working tree
// (a stale local checkout once put the old brand in a video: docs/MISTAKES.md #26).
//
// Source of truth (Newdryve): DESIGN.md, src/native/v2/theme2.js, design/redesign-2026/,
// assets/logo/, and the font packages pinned in package.json, all read at `ref` (origin/staging).
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const git = (repo, args) => execFileSync("git", ["-C", repo, ...args], { maxBuffer: 1 << 28 }).toString().trim();

// Paths whose change means the brand must be re-synced.
export const DESIGN_PATHS = ["DESIGN.md", "design/redesign-2026", "design/brand", "src/native/v2/theme2.js", "assets/logo"];

export function designHead(repo, ref, { fetch = true } = {}) {
  if (fetch) execFileSync("git", ["-C", repo, "fetch", "-q", "origin"], { stdio: "ignore" });
  const commit = git(repo, ["rev-parse", ref]);
  const design = git(repo, ["log", "-1", "--format=%H %cI", ref, "--", ...DESIGN_PATHS]).split(" ");
  return { ref, commit, designCommit: design[0], designDate: design[1] };
}

// LIGHT palette tokens from theme2.js. Values are hex literals or K.NAME constants.
export function parsePalette(themeSrc) {
  const consts = {};
  for (const m of themeSrc.matchAll(/^\s*([A-Z][A-Z0-9_]*):\s*"(#[0-9A-Fa-f]{6})"/gm)) consts[m[1]] = m[2].toUpperCase();
  const block = themeSrc.match(/const LIGHT\s*=\s*\{([\s\S]*?)\n\};/);
  if (!block) throw new Error("theme2.js: no LIGHT palette block");
  const out = {};
  for (const m of block[1].matchAll(/^\s*(\w+):\s*(?:"(#[0-9A-Fa-f]{6})"|K\.([A-Z0-9_]+))/gm)) {
    const v = m[2] ? m[2].toUpperCase() : consts[m[3]];
    if (v) out[m[1]] = v;
  }
  return out;
}

const CHROME = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
].find((p) => existsSync(p));

export function syncBrand({ repo, ref = "origin/staging", out, screens, log = console.error }) {
  const head = designHead(repo, ref);
  const tmp = mkdtempSync(join(tmpdir(), "cp-brand-"));
  try {
    // 1. Export the design source at ref.
    const tar = execFileSync("git", ["-C", repo, "archive", ref, "design/redesign-2026", "src/native/v2/theme2.js", "assets/logo", "package.json", "DESIGN.md"], { maxBuffer: 1 << 30 });
    execFileSync("tar", ["-x", "-C", tmp], { input: tar, maxBuffer: 1 << 30 });
    const designDir = join(tmp, "design", "redesign-2026");

    // 2. Render the drawings the app is built from.
    const mods = readdirSync(designDir).filter((f) => /^screens_\w+\.py$/.test(f)).map((f) => f.replace(/\.py$/, ""));
    execFileSync("python3", ["build.py", ...mods], { cwd: designDir, stdio: ["ignore", "ignore", "inherit"] });
    const manifest = {};
    for (const f of readdirSync(join(designDir, "manifest"))) for (const s of JSON.parse(readFileSync(join(designDir, "manifest", f), "utf8"))) manifest[s.name] = s;
    if (!CHROME) throw new Error("brand-sync needs Google Chrome to render screens");
    rmSync(join(out, "screens"), { recursive: true, force: true });
    mkdirSync(join(out, "screens"), { recursive: true });
    const rendered = {};
    for (const name of screens) {
      const s = manifest[name];
      if (!s) { log(`  screen "${name}" is not in the redesign; skipped`); continue; }
      const png = join(out, "screens", `${name}.png`);
      execFileSync(CHROME, ["--headless=new", "--hide-scrollbars", "--force-device-scale-factor=3", `--window-size=390,${s.h}`,
        "--virtual-time-budget=6000", `--screenshot=${png}`, `file://${join(designDir, "preview", `${name}.html`)}`], { stdio: "ignore" });
      rendered[name] = { title: s.title, width: 390 * 3, height: s.h * 3 };
    }

    // 3. Fonts: the exact packages the app pins.
    const pkg = JSON.parse(readFileSync(join(tmp, "package.json"), "utf8"));
    const want = {
      "@expo-google-fonts/bricolage-grotesque": { "BricolageGrotesque_700Bold.ttf": "BricolageGrotesque-Bold.ttf", "BricolageGrotesque_800ExtraBold.ttf": "BricolageGrotesque-ExtraBold.ttf" },
      "@expo-google-fonts/instrument-sans": { "InstrumentSans_400Regular.ttf": "InstrumentSans-Regular.ttf", "InstrumentSans_500Medium.ttf": "InstrumentSans-Medium.ttf", "InstrumentSans_600SemiBold.ttf": "InstrumentSans-SemiBold.ttf", "InstrumentSans_700Bold.ttf": "InstrumentSans-Bold.ttf" },
    };
    rmSync(join(out, "fonts"), { recursive: true, force: true });
    mkdirSync(join(out, "fonts"), { recursive: true });
    const fontVersions = {};
    for (const [name, files] of Object.entries(want)) {
      const range = pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];
      if (!range) throw new Error(`package.json at ${ref} no longer depends on ${name}`);
      const packDir = join(tmp, "pack", name.replace(/\W/g, "_"));
      mkdirSync(packDir, { recursive: true });
      const tgz = execFileSync("npm", ["pack", `${name}@${range}`, "--silent"], { cwd: packDir }).toString().trim().split("\n").at(-1);
      execFileSync("tar", ["-xzf", tgz], { cwd: packDir });
      const all = execFileSync("find", [join(packDir, "package"), "-name", "*.ttf"]).toString().trim().split("\n");
      for (const [from, to] of Object.entries(files)) {
        const src = all.find((p) => p.endsWith(`/${from}`));
        if (!src) throw new Error(`${name}: ${from} not found`);
        copyFileSync(src, join(out, "fonts", to));
      }
      fontVersions[name] = JSON.parse(readFileSync(join(packDir, "package", "package.json"), "utf8")).version;
    }
    writeFileSync(join(out, "fonts", "LICENSE.md"), "Bricolage Grotesque and Instrument Sans are licensed under the SIL Open Font License 1.1 (https://openfontlicense.org). Files from the @expo-google-fonts packages pinned by the app.\n");

    // 4. Palette and marks.
    const palette = parsePalette(readFileSync(join(tmp, "src", "native", "v2", "theme2.js"), "utf8"));
    for (const k of ["paper", "card", "ink", "fg2", "mint", "mintSoft", "pinkTint", "pinkSoft", "hotPink", "grey", "line"]) if (!palette[k]) throw new Error(`theme2.js LIGHT has no "${k}"`);
    copyFileSync(join(tmp, "assets", "logo", "newdryve-icon.svg"), join(out, "icon.svg"));
    rmSync(join(out, "logo.svg"), { force: true });

    return { head, palette, fontVersions, rendered };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
