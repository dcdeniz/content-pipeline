// Brand-driven HyperFrames scene generators. Each returns the HTML of one sub-composition.
// Every scene has a transparent root: the footage (or the speaker bubble over the paper
// stage) shows through.
//
// The look follows the brand's design rules (Newdryve: DESIGN.md at the synced commit):
// flat paper, forest ink, mint for the one key thing, pink only as tints, hot pink only the
// wordmark's y; display font for headings and figures, text font for everything else;
// sentence case, no tracked uppercase labels, headings without a full stop; no gradients,
// shadows, glows, blur or translucent overlays. Colours and fonts come from brand.json.

// Palette, filled by useBrand(); the defaults are Newdryve's synced values.
export const C = {
  paper: "#FBFAF6", card: "#FFFFFF", ink: "#0A3B2C", fg2: "#3F5F54", fg3: "#4F6A5F",
  mint: "#A5F0BC", mintSoft: "#D2F7DE", pinkTint: "#FFC4DC", pinkSoft: "#FFE4EF", hotPink: "#E8327F",
  grey: "#F1EFE8", grey2: "#ECE9E0", line: "#E3E0D6", faint: "#C7C4BA", onPrimary: "#FBFAF6",
};
export const F = { display: "Bricolage Grotesque", text: "Instrument Sans" };
let FONT_FILES = {
  display: { 700: "BricolageGrotesque-Bold.ttf", 800: "BricolageGrotesque-ExtraBold.ttf" },
  text: { 400: "InstrumentSans-Regular.ttf", 500: "InstrumentSans-Medium.ttf", 600: "InstrumentSans-SemiBold.ttf", 700: "InstrumentSans-Bold.ttf" },
};
let WORDMARK = { text: "newdryve", accent: "y" };

export function useBrand(brand) {
  if (!brand) return;
  for (const k of Object.keys(C)) if (brand.palette?.[k]) C[k] = brand.palette[k];
  if (brand.fonts?.display?.family) F.display = brand.fonts.display.family;
  if (brand.fonts?.text?.family) F.text = brand.fonts.text.family;
  if (brand.fonts) {
    const d = brand.fonts.display ?? {}, t = brand.fonts.text ?? {};
    FONT_FILES = {
      display: { 700: d.bold ?? FONT_FILES.display[700], 800: d.heavy ?? FONT_FILES.display[800] },
      text: { 400: t[400] ?? FONT_FILES.text[400], 500: t[500] ?? FONT_FILES.text[500], 600: t[600] ?? FONT_FILES.text[600], 700: t[700] ?? FONT_FILES.text[700] },
    };
  }
  if (brand.wordmark) WORDMARK = brand.wordmark;
}

export function layout(W, H) {
  const v = H > W;
  return v
    ? {
        v, W, H,
        bubble: { cx: 250, cy: 425, d: 250 },
        kicker: { x: 410, y: 330, w: 470, h: 190 },
        main: { x: 120, y: 600, w: 768, h: 480 },
        phone: { x: 500, y: 300, h: 790 },
        side: { x: 120, y: 600, w: 350 },
        cap: { bottom: 400, maxW: 760, size: 56, words: 4, chars: 22 }, // below the face, on the chest
        top: { x: 120, y: 300, w: 768 },
        type: { stat: 220, title: 64, quote: 88, body: 40, kicker: 34, hook: 80, keyword: 60, side: 52 },
      }
    : {
        v, W, H,
        bubble: { cx: 330, cy: 330, d: 300 },
        kicker: { x: 560, y: 150, w: 1160, h: 90 },
        main: { x: 560, y: 270, w: 1170, h: 580 },
        phone: { x: 1330, y: 110, h: 760 },
        side: { x: 560, y: 270, w: 700 },
        cap: { bottom: 100, maxW: 1500, size: 52, words: 6, chars: 42 },
        top: { x: 192, y: 140, w: 1536 },
        type: { stat: 260, title: 72, quote: 100, body: 38, kicker: 32, hook: 88, keyword: 60, side: 62 },
      };
}

const esc = (s) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Headings, labels and buttons never end with a full stop (questions keep their mark).
export const heading = (t) => String(t ?? "").trim().replace(/\.(\*\*)?$/, "$1");

// **word** marks the one key phrase: a mint highlight behind ink text (mint = the one thing).
const MARK = () => `white-space:nowrap;background:${C.mint};color:${C.ink};border-radius:0.18em;padding:0 0.12em;margin:0 -0.04em;-webkit-box-decoration-break:clone;box-decoration-break:clone;`;
export function rich(text) {
  return esc(text).replace(/\*\*(.+?)\*\*/g, (_, w) => `<span style="${MARK()}">${w}</span>`);
}

// Per-word spans for staggered reveals; marked words carry the mint highlight.
function richWords(text, cls) {
  const tokens = String(text).split(/\s+/).filter(Boolean);
  let inMark = false;
  return tokens
    .map((tok) => {
      let t = tok;
      if (t.startsWith("**")) { inMark = true; t = t.slice(2); }
      const close = t.includes("**");
      if (close) t = t.replace("**", "");
      const marked = inMark;
      if (close) inMark = false;
      return `<span class="${cls}" style="display:inline-block;${marked ? MARK() : ""}">${esc(t)}</span>`;
    })
    .join(" ");
}

function fontFaces() {
  const d = Object.entries(FONT_FILES.display).map(([w, f]) => `@font-face { font-family: "${F.display}"; src: url("assets/fonts/${f}"); font-weight: ${w}; }`);
  const t = Object.entries(FONT_FILES.text).map(([w, f]) => `@font-face { font-family: "${F.text}"; src: url("assets/fonts/${f}"); font-weight: ${w}; }`);
  return [...d, ...t].join("\n  ");
}

export function wordmarkHTML(size) {
  const { text, accent } = WORDMARK;
  const i = text.lastIndexOf(accent);
  const parts = i < 0 ? [text, "", ""] : [text.slice(0, i), accent, text.slice(i + 1)];
  return `<span style="font-family:'${F.display}',sans-serif;font-weight:800;font-size:${size}px;letter-spacing:-0.03em;line-height:1;color:${C.ink}">${esc(parts[0])}<span style="color:${C.hotPink}">${esc(parts[1])}</span>${esc(parts[2])}</span>`;
}

function wrap(id, L, css, body, script) {
  return `<template>
<style>
  ${fontFaces()}
  #root { position: absolute; inset: 0; font-family: "${F.text}", sans-serif; color: ${C.ink}; }
  #root .abs { position: absolute; }
  #root .abs > * { flex-shrink: 0; }
  #root .kicker { font-family: "${F.text}", sans-serif; font-weight: 600; color: ${C.fg2}; }
  #root .display { font-family: "${F.display}", sans-serif; font-weight: 700; letter-spacing: -0.025em; line-height: 1.08; }
${css}
</style>
<div id="root" data-composition-id="${id}" data-width="${L.W}" data-height="${L.H}">
${body}
</div>
<script>
(function () {
  const q = (s) => document.querySelector('[data-composition-id="${id}"] ' + s);
  const qa = (s) => Array.from(document.querySelectorAll('[data-composition-id="${id}"] ' + s));
  const tl = gsap.timeline({ paused: true });
${script}
  window.__timelines["${id}"] = tl;
})();
</script>
</template>
`;
}

// Sentence-case label beside the speaker bubble (portrait) or above the main area (landscape).
function kickerBlock(id, L, text) {
  if (!text) return "";
  const k = L.kicker;
  return `<div id="${id}-kicker" class="abs kicker" style="left:${k.x}px;top:${k.y}px;width:${k.w}px;height:${k.h}px;display:flex;align-items:center;font-size:${L.type.kicker}px;line-height:1.25;">${esc(heading(text))}</div>`;
}
const kickerJs = (id, b, t) => b.kicker ? `
  tl.fromTo(q("#${id}-kicker"), { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${t.enter});
  tl.fromTo(q("#${id}-kicker"), { opacity: 1 }, { opacity: 0, duration: 0.2, immediateRender: false }, ${t.exit});` : "";
const groupOut = (sel, at) => `
  tl.fromTo(q("${sel}"), { opacity: 1 }, { opacity: 0, duration: 0.22, ease: "power2.in", immediateRender: false }, ${at});`;

const fmtNumber = (b) => `(v) => ${JSON.stringify(b.prefix ?? "")} + v.toLocaleString("en-GB", { minimumFractionDigits: ${b.decimals ?? 0}, maximumFractionDigits: ${b.decimals ?? 0} }) + ${JSON.stringify(b.suffix ?? "")}`;

// Check mark in the app's outline icon style.
const CHECK = (size, color) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

export const scenes = {
  stat(b, L, t) {
    const id = b.id, m = L.main;
    const final = `${b.prefix ?? ""}${Number(b.value).toLocaleString("en-GB", { minimumFractionDigits: b.decimals ?? 0, maximumFractionDigits: b.decimals ?? 0 })}${b.suffix ?? ""}`;
    const body = `${kickerBlock(id, L, b.kicker)}
<div id="${id}-g" class="abs" style="left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px;display:flex;flex-direction:column;justify-content:center;">
  <div id="${id}-num" class="display" style="font-size:${L.type.stat}px;line-height:0.95;white-space:nowrap;font-variant-numeric:tabular-nums;">${esc(final)}</div>
  <div id="${id}-rule" style="height:10px;width:160px;background:${C.mint};border-radius:5px;margin:${L.v ? 28 : 32}px 0;transform-origin:left center;"></div>
  <div id="${id}-label" style="font-size:${L.type.body + 6}px;font-weight:500;line-height:1.25;color:${C.fg2};max-width:${m.w}px;">${rich(b.label ?? "")}</div>
</div>`;
    const from = Number(b.from ?? 0), to = Number(b.value);
    const js = `
  const fmt = ${fmtNumber(b)};
  const num = q("#${id}-num"); const o = { v: ${from} };
  tl.fromTo(q("#${id}-g"), { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: 0.6, ease: "expo.out" }, ${t.enter});
  tl.fromTo(o, { v: ${from} }, { v: ${to}, duration: 1.1, ease: "expo.out", onUpdate: () => { num.textContent = fmt(${b.decimals ? "o.v" : "Math.round(o.v)"}); } }, ${t.enter + 0.1});
  tl.fromTo(q("#${id}-rule"), { scaleX: 0 }, { scaleX: 1, duration: 0.6, ease: "expo.out" }, ${t.enter + 0.5});
  tl.fromTo(q("#${id}-label"), { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power2.out" }, ${t.enter + 0.6});
  ${kickerJs(id, b, t)}${groupOut(`#${id}-g`, t.exit)}`;
    return wrap(id, L, "", body, js);
  },

  bars(b, L, t) {
    const id = b.id, m = L.main;
    const max = Math.max(...b.bars.map((x) => Number(x.value)));
    const rowGap = L.v ? 30 : 34;
    const rows = b.bars.map((x, i) => {
      const pct = Math.max(2, (Number(x.value) / max) * 100);
      const hi = x.highlight;
      return `<div id="${id}-row${i}" style="margin-top:${i ? rowGap : 0}px;">
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:12px;">
      <span style="font-size:${L.type.body}px;font-weight:${hi ? 600 : 500};color:${hi ? C.ink : C.fg2};">${esc(x.label)}</span>
      <span class="display" style="font-size:${L.type.body * 1.4}px;">${esc(x.display ?? x.value)}</span>
    </div>
    <div style="height:${L.v ? 32 : 34}px;border-radius:999px;background:${C.grey2};overflow:hidden;">
      <div id="${id}-fill${i}" style="height:100%;width:${pct}%;border-radius:999px;background:${hi ? C.mint : C.faint};transform-origin:left center;"></div>
    </div>
  </div>`;
    }).join("\n");
    const body = `${kickerBlock(id, L, b.kicker)}
<div id="${id}-g" class="abs" style="left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px;display:flex;flex-direction:column;justify-content:center;">
  ${b.title ? `<div class="display" style="font-size:${L.type.title}px;margin-bottom:${L.v ? 34 : 44}px;">${rich(heading(b.title))}</div>` : ""}
  ${rows}
</div>`;
    const js = `
  tl.fromTo(q("#${id}-g"), { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: 0.55, ease: "expo.out" }, ${t.enter});
  ${kickerJs(id, b, t)}
  ${b.bars.map((x, i) => {
    const at = x.at != null ? Math.max(t.enter + 0.2, x.at - b.start) : t.enter + 0.35 + i * 0.18;
    return `tl.fromTo(q("#${id}-row${i}"), { opacity: 0 }, { opacity: 1, duration: 0.25 }, ${at.toFixed(3)});
  tl.fromTo(q("#${id}-fill${i}"), { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: "expo.out" }, ${(at + 0.05).toFixed(3)});`;
  }).join("\n  ")}${groupOut(`#${id}-g`, t.exit)}`;
    return wrap(id, L, "", body, js);
  },

  // A real app screen (the brand's synced drawings) in a flat phone frame. Regions are CSS px
  // of the 390-wide drawing; the phone shows 390×844 from `scroll` px down.
  phone(b, L, t, ctx) {
    const id = b.id, p = L.phone, s = L.side;
    const screen = ctx.screens[b.screen];
    if (!screen) throw new Error(`beat ${id}: unknown screen "${b.screen}" (see brands/<brand>/screens.json)`);
    const VW = 390, VH = 844, scroll = Number(b.scroll ?? 0);
    const bezel = Math.round(p.h * 0.018);
    const innerH = p.h - 2 * bezel, innerW = Math.round(innerH * (VW / VH));
    const pw = innerW + 2 * bezel, radius = Math.round(p.h * 0.07);
    const imgH = Math.round(innerW * (screen.height / screen.width)); // image height at the phone's width
    const k = innerW / VW; // css px -> phone px
    const hl = typeof b.highlight === "string" ? screen.regions?.[b.highlight] : b.highlight;
    if (typeof b.highlight === "string" && !hl) throw new Error(`beat ${id}: screen "${b.screen}" has no region "${b.highlight}"`);
    const zoom = b.zoom;
    const textW = L.v ? s.w : p.x - s.x - 70;
    const ring = Math.max(5, Math.round(innerW * 0.016));
    const body = `
<div id="${id}-phone" class="abs" style="left:${p.x + (L.v ? Math.round((388 - pw) / 2) : 0)}px;top:${p.y}px;width:${pw}px;height:${p.h}px;border-radius:${radius}px;background:${C.ink};padding:${bezel}px;">
  <div style="position:relative;width:${innerW}px;height:${innerH}px;border-radius:${radius - bezel}px;overflow:hidden;background:${C.paper};">
    <div id="${id}-screen" style="position:absolute;left:0;top:0;width:${innerW}px;height:${innerH}px;transform-origin:50% ${zoom ? (zoom.y * 100).toFixed(1) : 50}%;">
      <img id="${id}-img" src="assets/screens/${esc(screen.file)}" alt="" style="position:absolute;left:0;top:${-Math.round(scroll * k)}px;width:${innerW}px;height:${imgH}px;display:block;" />
      ${hl ? `<div id="${id}-hl" style="position:absolute;left:${Math.round(hl.x * k - ring)}px;top:${Math.round((hl.y - scroll) * k - ring)}px;width:${Math.round(hl.w * k + 2 * ring)}px;height:${Math.round(hl.h * k + 2 * ring)}px;border:${ring}px solid ${C.ink};border-radius:${Math.round(18 * k + ring)}px;"></div>` : ""}
    </div>
  </div>
</div>
<div id="${id}-text" class="abs" style="left:${s.x}px;top:${L.v ? s.y : s.y + 60}px;width:${textW}px;">
  ${b.title ? `<div class="display" style="font-size:${L.type.side}px;">${rich(heading(b.title))}</div>` : ""}
  ${b.sub ? `<div style="margin-top:${L.v ? 22 : 28}px;font-size:${L.type.body - (L.v ? 4 : 0)}px;font-weight:500;line-height:1.3;color:${C.fg2};">${rich(b.sub)}</div>` : ""}
</div>`;
    const hlAt = hl ? Math.max(t.enter + 0.5, (b.highlightAt ?? b.start + t.enter + 0.9) - b.start) : 0;
    const zAt = zoom ? (zoom.at != null ? Math.max(t.enter + 0.5, zoom.at - b.start) : t.enter + 1.2) : 0;
    const js = `
  tl.fromTo(q("#${id}-phone"), { opacity: 0, y: 120, scale: 1.05 }, { opacity: 1, y: 0, scale: 1, duration: 0.75, ease: "expo.out" }, ${t.enter});
  tl.fromTo(q("#${id}-text"), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.4, ease: "expo.out" }, ${t.enter + 0.25});
  ${zoom ? `tl.fromTo(q("#${id}-screen"), { scale: 1 }, { scale: ${zoom.scale ?? 1.6}, duration: 0.7, ease: "power2.inOut" }, ${zAt.toFixed(3)});` : ""}
  ${hl ? `tl.fromTo(q("#${id}-hl"), { opacity: 0, scale: 1.12 }, { opacity: 1, scale: 1, duration: 0.45, ease: "expo.out" }, ${hlAt.toFixed(3)});` : ""}
  tl.fromTo(q("#${id}-phone"), { opacity: 1, y: 0 }, { opacity: 0, y: 60, duration: 0.3, ease: "power3.in", immediateRender: false }, ${t.exit});
  tl.fromTo(q("#${id}-text"), { opacity: 1 }, { opacity: 0, duration: 0.2, ease: "power2.in", immediateRender: false }, ${t.exit});`;
    return wrap(id, L, "", body, js);
  },

  list(b, L, t) {
    const id = b.id, m = L.main;
    const dot = L.v ? 44 : 46;
    const items = b.items.map((it, i) => {
      const text = typeof it === "string" ? it : it.text;
      return `<div id="${id}-i${i}" style="display:flex;align-items:center;gap:${L.v ? 22 : 26}px;margin-top:${i ? (L.v ? 20 : 24) : 0}px;">
    <span style="flex:none;width:${dot}px;height:${dot}px;border-radius:50%;background:${C.mint};display:flex;align-items:center;justify-content:center;">${CHECK(Math.round(dot * 0.6), C.ink)}</span>
    <span style="font-size:${L.type.body + 6}px;font-weight:600;line-height:1.2;">${rich(heading(text))}</span>
  </div>`;
    }).join("\n");
    const body = `${kickerBlock(id, L, b.kicker)}
<div id="${id}-g" class="abs" style="left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px;display:flex;flex-direction:column;justify-content:center;">
  ${b.title ? `<div id="${id}-title" class="display" style="font-size:${L.type.title}px;margin-bottom:${L.v ? 34 : 40}px;">${rich(heading(b.title))}</div>` : ""}
  ${items}
</div>`;
    const js = `
  ${kickerJs(id, b, t)}
  ${b.title ? `tl.fromTo(q("#${id}-title"), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.4, ease: "expo.out" }, ${t.enter});` : ""}
  ${b.items.map((it, i) => {
    const at = typeof it === "object" && it.at != null ? Math.max(t.enter + 0.15, it.at - b.start) : t.enter + 0.3 + i * 0.12;
    return `tl.fromTo(q("#${id}-i${i}"), { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.5, ease: "expo.out" }, ${at.toFixed(3)});`;
  }).join("\n  ")}${groupOut(`#${id}-g`, t.exit)}`;
    return wrap(id, L, "", body, js);
  },

  quote(b, L, t) {
    const id = b.id, m = L.main;
    const body = `${kickerBlock(id, L, b.kicker)}
<div id="${id}-g" class="abs display" style="left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px;display:flex;align-items:center;font-size:${b.size ?? L.type.quote}px;line-height:1.08;">
  <div>${richWords(heading(b.text), `${id}-w`)}</div>
</div>`;
    const js = `
  ${kickerJs(id, b, t)}
  tl.fromTo(qa(".${id}-w"), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.3, stagger: 0.07, ease: "expo.out" }, ${t.enter});${groupOut(`#${id}-g`, t.exit)}`;
    return wrap(id, L, "", body, js);
  },

  cta(b, L, t) {
    const id = b.id, m = L.main;
    const body = `
<div id="${id}-g" class="abs" style="left:${m.x}px;top:${m.y - (L.v ? 20 : 0)}px;width:${m.w}px;min-height:${m.h}px;display:flex;flex-direction:column;justify-content:center;">
  <div id="${id}-logo" style="flex:none;">${wordmarkHTML(L.v ? 96 : 110)}</div>
  <div id="${id}-line" class="display" style="font-size:${L.type.quote}px;margin-top:${L.v ? 34 : 40}px;">${rich(heading(b.line ?? ""))}</div>
  ${b.sub ? `<div id="${id}-sub" style="font-size:${L.type.body}px;font-weight:500;color:${C.fg2};margin-top:${L.v ? 22 : 26}px;line-height:1.3;">${rich(b.sub)}</div>` : ""}
  ${b.button ? `<div id="${id}-btn" style="flex:none;align-self:flex-start;margin-top:${L.v ? 40 : 48}px;background:${C.ink};color:${C.onPrimary};font-weight:700;font-size:${L.type.body}px;height:${L.v ? 104 : 110}px;padding:0 ${L.v ? 56 : 64}px;border-radius:999px;display:flex;align-items:center;">${esc(heading(b.button))}</div>` : ""}
</div>`;
    const js = `
  tl.fromTo(q("#${id}-logo"), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.6, ease: "expo.out" }, ${t.enter});
  tl.fromTo(q("#${id}-line"), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.45, ease: "expo.out" }, ${t.enter + 0.25});
  ${b.sub ? `tl.fromTo(q("#${id}-sub"), { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${t.enter + 0.5});` : ""}
  ${b.button ? `tl.fromTo(q("#${id}-btn"), { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 0.5, ease: "expo.out" }, ${t.enter + 0.7});` : ""}`;
    return wrap(id, L, "", body, js);
  },

  // Overlay on the footage: one phrase in a solid mint pill.
  keyword(b, L, t) {
    const id = b.id, tp = L.top;
    const text = heading(b.text).replace(/\*\*/g, "");
    const body = `
<div class="abs" style="left:${tp.x}px;top:${b.y ?? tp.y}px;width:${tp.w}px;display:flex;justify-content:center;">
  <div id="${id}-pill" class="display" style="background:${C.mint};color:${C.ink};font-size:${b.size ?? L.type.keyword}px;line-height:1.05;padding:${L.v ? "22px 38px 26px" : "22px 44px 26px"};border-radius:999px;text-align:center;max-width:${tp.w}px;">${esc(text)}</div>
</div>`;
    const js = `
  tl.fromTo(q("#${id}-pill"), { opacity: 0, scale: 0.88 }, { opacity: 1, scale: 1, duration: 0.4, ease: "back.out(1.5)" }, 0.02);
  tl.fromTo(q("#${id}-pill"), { opacity: 1 }, { opacity: 0, scale: 0.96, duration: 0.2, ease: "power2.in", immediateRender: false }, ${t.exitOverlay});`;
    return wrap(id, L, "", body, js);
  },

  // Overlay: the opening title on a solid paper card over the footage.
  hook(b, L, t) {
    const id = b.id, tp = L.top;
    const body = `
<div id="${id}-box" class="abs" style="left:${tp.x - 8}px;top:${tp.y - 40}px;width:${tp.w + 16}px;background:${C.paper};border-radius:32px;padding:${L.v ? "36px 40px 42px" : "40px 48px 46px"};">
  ${b.kicker ? `<div id="${id}-k" class="kicker" style="font-size:${L.type.kicker}px;margin-bottom:14px;">${esc(heading(b.kicker))}</div>` : ""}
  <div class="display" style="font-size:${b.size ?? L.type.hook}px;line-height:1.05;">${richWords(heading(b.text), `${id}-w`)}</div>
</div>`;
    const js = `
  tl.fromTo(q("#${id}-box"), { opacity: 0, y: -24 }, { opacity: 1, y: 0, duration: 0.45, ease: "expo.out" }, 0);
  tl.fromTo(qa(".${id}-w"), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3, stagger: 0.07, ease: "expo.out" }, 0.15);
  tl.fromTo(q("#${id}-box"), { opacity: 1 }, { opacity: 0, y: -16, duration: 0.24, ease: "power2.in", immediateRender: false }, ${t.exitOverlay});`;
    return wrap(id, L, "", body, js);
  },
};

export const STAGE_TYPES = new Set(["stat", "bars", "phone", "list", "quote", "cta"]);
export const OVERLAY_TYPES = new Set(["keyword", "hook"]);

// Caption groups: one group on screen at a time.
export function captionGroups(words, L, opts = {}) {
  const maxWords = opts.words ?? L.cap.words;
  const maxChars = opts.chars ?? L.cap.chars;
  const groups = [];
  let cur = [];
  const flush = () => { if (cur.length) groups.push(cur); cur = []; };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = cur.at(-1);
    const chars = cur.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length;
    if (prev && (w.start - prev.end >= 0.15 || cur.length >= maxWords || chars > maxChars)) flush();
    cur.push(w);
    if (/[.?!,;:]$/.test(w.text) && cur.length >= 2) flush();
  }
  flush();
  // Sequential: a group never opens before the previous one has fully closed.
  const out = [];
  groups.forEach((g, k) => {
    const next = groups[k + 1];
    const prevEnd = out.at(-1)?.end ?? 0;
    const start = Math.max(0, prevEnd, g[0].start - 0.05);
    let end = next ? Math.min(next[0].start - 0.05, g.at(-1).end + 0.6) : g.at(-1).end + 0.6;
    end = Math.max(end, start + 0.2);
    out.push({ words: g, start, end });
  });
  return out;
}

// Captions: a solid forest pill, paper text, the spoken word lit in mint (no translucent overlay).
export function captionsScene(id, L, groups) {
  const html = groups
    .map((g, k) => `  <div id="cg${k}" class="cg"><span class="pill">${g.words
      .map((w, j) => `<span id="cw${k}_${j}" class="cw">${esc(w.text)}</span>`)
      .join(" ")}</span></div>`)
    .join("\n");
  const css = `
  #root .cg { position: absolute; left: 0; right: 0; bottom: ${L.cap.bottom}px; text-align: center; opacity: 0; visibility: hidden; overflow: visible; }
  #root .pill { display: inline-block; max-width: ${L.cap.maxW}px; background: ${C.ink}; color: ${C.onPrimary}; font-family: "${F.text}", sans-serif; font-weight: 700; font-size: ${L.cap.size}px; line-height: 1.2; padding: ${L.v ? "14px 30px 16px" : "12px 28px 14px"}; border-radius: 28px; }`;
  const js = groups
    .map((g, k) => {
      const lines = [
        `tl.set("#cg${k}", { visibility: "visible" }, ${g.start.toFixed(3)});`,
        `tl.fromTo("#cg${k}", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.12, ease: "power2.out" }, ${g.start.toFixed(3)});`,
      ];
      g.words.forEach((w, j) => {
        const nextStart = g.words[j + 1]?.start ?? g.end;
        lines.push(`tl.fromTo("#cw${k}_${j}", { color: "${C.onPrimary}" }, { color: "${C.mint}", duration: ${Math.max(0.001, Math.min(0.06, nextStart - w.start - 0.005)).toFixed(3)}, immediateRender: false }, ${w.start.toFixed(3)});`);
        if (j < g.words.length - 1) lines.push(`tl.set("#cw${k}_${j}", { color: "${C.onPrimary}" }, ${nextStart.toFixed(3)});`);
      });
      lines.push(`tl.to("#cg${k}", { opacity: 0, duration: 0.1, ease: "power2.in" }, ${(g.end - 0.1).toFixed(3)});`);
      lines.push(`tl.set("#cg${k}", { opacity: 0, visibility: "hidden" }, ${g.end.toFixed(3)});`);
      return "  " + lines.join("\n  ");
    })
    .join("\n");
  return `<template>
<style>
  @font-face { font-family: "${F.text}"; src: url("assets/fonts/${FONT_FILES.text[700]}"); font-weight: 700; }
  #root { position: absolute; inset: 0; }
${css}
</style>
<div id="root" data-composition-id="${id}" data-width="${L.W}" data-height="${L.H}" data-layout-allow-caption-zone>
${html}
</div>
<script>
(function () {
  const tl = gsap.timeline({ paused: true });
${js}
  window.__timelines["${id}"] = tl;
})();
</script>
</template>
`;
}
