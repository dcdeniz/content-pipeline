// Newdryve-branded HyperFrames scene generators. Each returns the HTML of one
// sub-composition file. Every scene has a transparent root: the footage (or the
// speaker bubble over the cream stage) shows through.

export const C = {
  stage: "#F4F2EC",
  surface: "#FFFFFF",
  ink: "#1B1A16",
  fg2: "#57544C",
  line: "#E4E1D9",
  faint: "#C7C4BA",
  pink: "#FF4D73",
  pinkText: "#A8193A",
  pinkSoft: "#FF8CA4",
  inkOnPink: "#1C0509",
  green: "#6FCB92",
  greenSoft: "#8ADBA8",
  greenText: "#286044",
  greenCard: "#2E6B4F",
  creamText: "#F2EFE7",
  amber: "#EFA93B",
};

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
        cap: { bottom: 400, maxW: 760, size: 58, words: 4, chars: 22 }, // below the face, on the chest
        top: { x: 120, y: 300, w: 768 },
        type: { stat: 220, title: 66, quote: 92, body: 40, kicker: 28, hook: 88, keyword: 66, side: 54 },
      }
    : {
        v, W, H,
        bubble: { cx: 330, cy: 330, d: 300 },
        kicker: { x: 560, y: 150, w: 1160, h: 90 },
        main: { x: 560, y: 270, w: 1170, h: 580 },
        phone: { x: 1330, y: 110, h: 760 },
        side: { x: 560, y: 270, w: 700 },
        cap: { bottom: 100, maxW: 1500, size: 54, words: 6, chars: 42 },
        top: { x: 192, y: 140, w: 1536 },
        type: { stat: 260, title: 72, quote: 104, body: 38, kicker: 26, hook: 92, keyword: 64, side: 64 },
      };
}

const esc = (s) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// **word** -> accent span; a trailing . ? ! gets the brand's pink punctuation.
export function rich(text, accentColor = C.pinkText) {
  let out = esc(text).replace(/\*\*(.+?)\*\*/g, `<span style="color:${accentColor}">$1</span>`);
  out = out.replace(/([.?!])(\s*)$/, `<span style="color:${C.pink}">$1</span>$2`);
  return out;
}
const plain = (t) => String(t ?? "").replace(/\*\*/g, "");

// Split rich text into per-word spans for staggered reveals.
function richWords(text, cls, accentColor = C.pinkText) {
  const tokens = String(text).split(/\s+/).filter(Boolean);
  let inAccent = false;
  return tokens
    .map((tok, i) => {
      let t = tok;
      const open = t.startsWith("**");
      if (open) { inAccent = true; t = t.slice(2); }
      const close = t.includes("**");
      if (close) t = t.replace("**", "");
      const colored = inAccent;
      if (close) inAccent = false;
      const last = i === tokens.length - 1;
      let html = esc(t);
      if (last) html = html.replace(/([.?!])$/, `<span style="color:${C.pink}">$1</span>`);
      return `<span class="${cls}" style="display:inline-block;${colored ? `color:${accentColor};` : ""}">${html}</span>`;
    })
    .join(" ");
}

const FONTS = `
  @font-face { font-family: "ND Serif"; src: url("assets/fonts/InstrumentSerif-Regular.ttf"); font-weight: 400; }
  @font-face { font-family: "ND Serif"; src: url("assets/fonts/InstrumentSerif-Italic.ttf"); font-weight: 400; font-style: italic; }
  @font-face { font-family: "ND Sans"; src: url("assets/fonts/InstrumentSans-Regular.ttf"); font-weight: 400; }
  @font-face { font-family: "ND Sans"; src: url("assets/fonts/InstrumentSans-Medium.ttf"); font-weight: 500; }
  @font-face { font-family: "ND Sans"; src: url("assets/fonts/InstrumentSans-SemiBold.ttf"); font-weight: 600; }
  @font-face { font-family: "ND Sans"; src: url("assets/fonts/InstrumentSans-Bold.ttf"); font-weight: 700; }`;

function wrap(id, L, css, body, script) {
  return `<template>
<style>${FONTS}
  #root { position: absolute; inset: 0; font-family: "ND Sans", sans-serif; color: ${C.ink}; }
  #root .abs { position: absolute; }
  #root .kicker { font-family: "ND Sans"; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; color: ${C.fg2}; }
  #root .serif { font-family: "ND Serif", serif; font-weight: 400; letter-spacing: -0.01em; line-height: 1.02; }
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

// Kicker that sits beside the speaker bubble (vertical) or above the main area (landscape).
function kickerBlock(id, L, text) {
  if (!text) return { html: "", js: "" };
  const k = L.kicker;
  const html = `<div id="${id}-kicker" class="abs kicker" style="left:${k.x}px;top:${k.y}px;width:${k.w}px;height:${k.h}px;display:flex;align-items:center;font-size:${L.type.kicker}px;line-height:1.3;">${esc(text)}</div>`;
  return { html, js: "" };
}

// Shared enter/exit for a whole content group.
function groupInOut(sel, enter, dur, exitAt) {
  return `
  tl.fromTo(q("${sel}"), { opacity: 0, y: 40, filter: "blur(6px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.55, ease: "expo.out" }, ${enter});
  tl.fromTo(q("${sel}"), { opacity: 1 }, { opacity: 0, filter: "blur(6px)", duration: 0.25, ease: "power2.in", immediateRender: false }, ${exitAt});`;
}

const fmtNumber = (b) => `(v) => ${JSON.stringify(b.prefix ?? "")} + v.toLocaleString("en-GB", { minimumFractionDigits: ${b.decimals ?? 0}, maximumFractionDigits: ${b.decimals ?? 0} }) + ${JSON.stringify(b.suffix ?? "")}`;

export const scenes = {
  stat(b, L, t) {
    const id = b.id, m = L.main;
    const k = kickerBlock(id, L, b.kicker);
    const final = `${b.prefix ?? ""}${Number(b.value).toLocaleString("en-GB", { minimumFractionDigits: b.decimals ?? 0, maximumFractionDigits: b.decimals ?? 0 })}${b.suffix ?? ""}`;
    const body = `${k.html}
<div id="${id}-g" class="abs" style="left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px;display:flex;flex-direction:column;justify-content:center;">
  <div id="${id}-num" class="serif" style="font-size:${L.type.stat}px;line-height:0.95;white-space:nowrap;">${esc(final)}</div>
  <div id="${id}-rule" style="height:4px;width:140px;background:${C.pink};border-radius:2px;margin:${L.v ? 26 : 30}px 0 ${L.v ? 26 : 30}px;transform-origin:left center;"></div>
  <div id="${id}-label" style="font-size:${L.type.body + 6}px;font-weight:500;line-height:1.22;color:${C.fg2};max-width:${m.w}px;">${rich(b.label ?? "")}</div>
</div>`;
    const from = Number(b.from ?? 0), to = Number(b.value);
    const js = `
  const fmt = ${fmtNumber(b)};
  const num = q("#${id}-num"); const o = { v: ${from} };
  tl.fromTo(q("#${id}-g"), { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: 0.6, ease: "expo.out" }, ${t.enter});
  tl.fromTo(o, { v: ${from} }, { v: ${to}, duration: 1.1, ease: "expo.out", onUpdate: () => { num.textContent = fmt(${b.decimals ? "o.v" : "Math.round(o.v)"}); } }, ${t.enter + 0.1});
  tl.fromTo(q("#${id}-rule"), { scaleX: 0 }, { scaleX: 1, duration: 0.6, ease: "expo.out" }, ${t.enter + 0.5});
  tl.fromTo(q("#${id}-label"), { opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.3, ease: "power2.out" }, ${t.enter + 0.6});
  ${b.kicker ? `tl.fromTo(q("#${id}-kicker"), { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${t.enter});
  tl.fromTo(q("#${id}-kicker"), { opacity: 1 }, { opacity: 0, duration: 0.2, immediateRender: false }, ${t.exit});` : ""}
  tl.fromTo(q("#${id}-g"), { opacity: 1 }, { opacity: 0, filter: "blur(6px)", duration: 0.25, ease: "power2.in", immediateRender: false }, ${t.exit});`;
    return wrap(id, L, "", body, js);
  },

  bars(b, L, t) {
    const id = b.id, m = L.main;
    const k = kickerBlock(id, L, b.kicker);
    const max = Math.max(...b.bars.map((x) => Number(x.value)));
    const rowGap = L.v ? 30 : 34;
    const rows = b.bars
      .map((x, i) => {
        const pct = Math.max(2, (Number(x.value) / max) * 100);
        const hi = x.highlight;
        return `<div id="${id}-row${i}" style="margin-top:${i ? rowGap : 0}px;">
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:12px;">
      <span style="font-size:${L.type.body}px;font-weight:500;color:${hi ? C.ink : C.fg2};">${esc(x.label)}</span>
      <span class="serif" style="font-size:${L.type.body * 1.5}px;color:${hi ? C.pinkText : C.ink};">${esc(x.display ?? x.value)}</span>
    </div>
    <div style="height:${L.v ? 30 : 32}px;border-radius:16px;background:${C.line};overflow:hidden;">
      <div id="${id}-fill${i}" style="height:100%;width:${pct}%;border-radius:16px;background:${hi ? C.pink : C.greenCard};transform-origin:left center;"></div>
    </div>
  </div>`;
      })
      .join("\n");
    const body = `${k.html}
<div id="${id}-g" class="abs" style="left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px;display:flex;flex-direction:column;justify-content:center;">
  ${b.title ? `<div class="serif" style="font-size:${L.type.title}px;margin-bottom:${L.v ? 34 : 44}px;">${rich(b.title)}</div>` : ""}
  ${rows}
</div>`;
    const js = `${groupInOut(`#${id}-g`, t.enter, 0, t.exit)}
  ${b.kicker ? `tl.fromTo(q("#${id}-kicker"), { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${t.enter});
  tl.fromTo(q("#${id}-kicker"), { opacity: 1 }, { opacity: 0, duration: 0.2, immediateRender: false }, ${t.exit});` : ""}
  ${b.bars
    .map((x, i) => {
      const at = x.at != null ? Math.max(t.enter + 0.2, x.at - b.start) : t.enter + 0.35 + i * 0.18;
      return `tl.fromTo(q("#${id}-row${i}"), { opacity: 0.0 }, { opacity: 1, duration: 0.25 }, ${at.toFixed(3)});
  tl.fromTo(q("#${id}-fill${i}"), { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: "expo.out" }, ${(at + 0.05).toFixed(3)});`;
    })
    .join("\n  ")}`;
    return wrap(id, L, "", body, js);
  },

  phone(b, L, t, ctx) {
    const id = b.id, p = L.phone, s = L.side;
    const screen = ctx.screens[b.screen];
    if (!screen) throw new Error(`beat ${id}: unknown screen "${b.screen}" (see video/brand/screens.json)`);
    const bezel = Math.round(p.h * 0.016);
    const innerH = p.h - 2 * bezel;
    const innerW = Math.round(innerH * (screen.width / screen.height));
    const pw = innerW + 2 * bezel;
    const radius = Math.round(p.h * 0.068);
    const hl = typeof b.highlight === "string" ? { ...screen.regions?.[b.highlight] } : b.highlight;
    if (typeof b.highlight === "string" && !screen.regions?.[b.highlight]) throw new Error(`beat ${id}: screen "${b.screen}" has no region "${b.highlight}"`);
    if (hl && b.highlightAt != null) hl.at = b.highlightAt;
    const zoom = b.zoom;
    const textW = L.v ? s.w : p.x - s.x - 70;
    const body = `
<div id="${id}-phone" class="abs" style="left:${p.x + (L.v ? Math.round((388 - pw) / 2) : 0)}px;top:${p.y}px;width:${pw}px;height:${p.h}px;border-radius:${radius}px;background:${C.ink};padding:${bezel}px;box-shadow:0 40px 80px rgba(27,26,22,0.22),0 8px 20px rgba(27,26,22,0.12);">
  <div style="position:relative;width:${innerW}px;height:${innerH}px;border-radius:${radius - bezel}px;overflow:hidden;background:#fff;">
    <div id="${id}-screen" style="position:absolute;inset:0;transform-origin:50% ${zoom ? (zoom.y * 100).toFixed(1) : 50}%;">
      <img id="${id}-img" src="assets/screens/${esc(screen.file)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" />
      ${hl ? `<div id="${id}-hl" style="position:absolute;left:${(hl.x * 100).toFixed(2)}%;top:${(hl.y * 100).toFixed(2)}%;width:${(hl.w * 100).toFixed(2)}%;height:${(hl.h * 100).toFixed(2)}%;border:${Math.max(4, Math.round(innerW * 0.012))}px solid ${C.pink};border-radius:${Math.round(innerW * 0.04)}px;box-shadow:0 0 0 9999px rgba(27,26,22,0.28);"></div>` : ""}
    </div>
  </div>
</div>
<div id="${id}-text" class="abs" style="left:${s.x}px;top:${L.v ? s.y : s.y + 60}px;width:${textW}px;">
  ${b.title ? `<div class="serif" style="font-size:${L.type.side}px;">${rich(b.title)}</div>` : ""}
  ${b.sub ? `<div style="margin-top:${L.v ? 22 : 28}px;font-size:${L.type.body - (L.v ? 4 : 0)}px;font-weight:500;line-height:1.3;color:${C.fg2};">${rich(b.sub)}</div>` : ""}
</div>`;
    const hlAt = hl ? (hl.at != null ? Math.max(t.enter + 0.5, hl.at - b.start) : t.enter + 0.9) : 0;
    const zAt = zoom ? (zoom.at != null ? Math.max(t.enter + 0.5, zoom.at - b.start) : t.enter + 1.2) : 0;
    const js = `
  tl.fromTo(q("#${id}-phone"), { opacity: 0, y: 120, scale: 1.06 }, { opacity: 1, y: 0, scale: 1, duration: 0.75, ease: "expo.out" }, ${t.enter});
  tl.fromTo(q("#${id}-text"), { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.3, ease: "power2.out" }, ${t.enter + 0.25});
  ${zoom ? `tl.fromTo(q("#${id}-screen"), { scale: 1 }, { scale: ${zoom.scale ?? 1.6}, duration: 0.7, ease: "power2.inOut" }, ${zAt.toFixed(3)});` : ""}
  ${hl ? `tl.fromTo(q("#${id}-hl"), { opacity: 0, scale: 1.12 }, { opacity: 1, scale: 1, duration: 0.45, ease: "expo.out" }, ${hlAt.toFixed(3)});` : ""}
  tl.fromTo(q("#${id}-phone"), { opacity: 1, y: 0 }, { opacity: 0, y: 60, duration: 0.3, ease: "power3.in", immediateRender: false }, ${t.exit});
  tl.fromTo(q("#${id}-text"), { opacity: 1 }, { opacity: 0, duration: 0.2, ease: "power2.in", immediateRender: false }, ${t.exit});`;
    return wrap(id, L, "", body, js);
  },

  list(b, L, t) {
    const id = b.id, m = L.main;
    const k = kickerBlock(id, L, b.kicker);
    const dot = b.tone === "warn" ? C.amber : b.tone === "bad" ? C.pink : C.green;
    const items = b.items
      .map((it, i) => {
        const text = typeof it === "string" ? it : it.text;
        return `<div id="${id}-i${i}" style="display:flex;align-items:baseline;gap:${L.v ? 22 : 26}px;margin-top:${i ? (L.v ? 22 : 26) : 0}px;">
    <span style="flex:none;width:${L.v ? 16 : 18}px;height:${L.v ? 16 : 18}px;border-radius:50%;background:${dot};transform:translateY(-4px);"></span>
    <span style="font-size:${L.type.body + 8}px;font-weight:500;line-height:1.2;">${rich(text)}</span>
  </div>`;
      })
      .join("\n");
    const body = `${k.html}
<div id="${id}-g" class="abs" style="left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px;display:flex;flex-direction:column;justify-content:center;">
  ${b.title ? `<div id="${id}-title" class="serif" style="font-size:${L.type.title}px;margin-bottom:${L.v ? 34 : 40}px;">${rich(b.title)}</div>` : ""}
  ${items}
</div>`;
    const js = `
  ${b.kicker ? `tl.fromTo(q("#${id}-kicker"), { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${t.enter});
  tl.fromTo(q("#${id}-kicker"), { opacity: 1 }, { opacity: 0, duration: 0.2, immediateRender: false }, ${t.exit});` : ""}
  ${b.title ? `tl.fromTo(q("#${id}-title"), { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.2, ease: "power2.out" }, ${t.enter});` : ""}
  ${b.items
    .map((it, i) => {
      const at = typeof it === "object" && it.at != null ? Math.max(t.enter + 0.15, it.at - b.start) : t.enter + 0.3 + i * 0.12;
      return `tl.fromTo(q("#${id}-i${i}"), { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.5, ease: "expo.out" }, ${at.toFixed(3)});`;
    })
    .join("\n  ")}
  tl.fromTo(q("#${id}-g"), { opacity: 1 }, { opacity: 0, filter: "blur(6px)", duration: 0.25, ease: "power2.in", immediateRender: false }, ${t.exit});`;
    return wrap(id, L, "", body, js);
  },

  quote(b, L, t) {
    const id = b.id, m = L.main;
    const k = kickerBlock(id, L, b.kicker);
    const body = `${k.html}
<div id="${id}-g" class="abs serif" style="left:${m.x}px;top:${m.y}px;width:${m.w}px;height:${m.h}px;display:flex;align-items:center;font-size:${b.size ?? L.type.quote}px;line-height:1.04;">
  <div>${richWords(b.text, `${id}-w`)}</div>
</div>`;
    const js = `
  ${b.kicker ? `tl.fromTo(q("#${id}-kicker"), { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${t.enter});
  tl.fromTo(q("#${id}-kicker"), { opacity: 1 }, { opacity: 0, duration: 0.2, immediateRender: false }, ${t.exit});` : ""}
  tl.fromTo(qa(".${id}-w"), { opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.13, stagger: 0.067, ease: "power2.out" }, ${t.enter});
  tl.fromTo(q("#${id}-g"), { opacity: 1 }, { opacity: 0, filter: "blur(6px)", duration: 0.25, ease: "power2.in", immediateRender: false }, ${t.exit});`;
    return wrap(id, L, "", body, js);
  },

  cta(b, L, t) {
    const id = b.id, m = L.main;
    const logoH = L.v ? 84 : 96;
    const body = `
<div id="${id}-g" class="abs" style="left:${m.x}px;top:${m.y - (L.v ? 20 : 0)}px;width:${m.w}px;height:${m.h}px;display:flex;flex-direction:column;justify-content:center;">
  <img id="${id}-logo" src="assets/logo.svg" alt="Newdryve" style="height:${logoH}px;width:${Math.round(logoH * 3.25)}px;margin-left:-${Math.round(logoH * 0.22)}px;" />
  <div id="${id}-line" class="serif" style="font-size:${L.type.quote}px;margin-top:${L.v ? 30 : 36}px;">${rich(b.line ?? "")}</div>
  ${b.sub ? `<div id="${id}-sub" style="font-size:${L.type.body}px;font-weight:500;color:${C.fg2};margin-top:${L.v ? 24 : 28}px;line-height:1.3;">${rich(b.sub)}</div>` : ""}
  ${b.button ? `<div id="${id}-btn" style="align-self:flex-start;margin-top:${L.v ? 40 : 48}px;background:${C.pink};color:${C.inkOnPink};font-weight:600;font-size:${L.type.body}px;padding:${L.v ? "22px 40px" : "24px 46px"};border-radius:999px;">${esc(b.button)}</div>` : ""}
</div>`;
    const js = `
  tl.fromTo(q("#${id}-logo"), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.6, ease: "expo.out" }, ${t.enter});
  tl.fromTo(q("#${id}-line"), { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.2, ease: "power2.out" }, ${t.enter + 0.25});
  ${b.sub ? `tl.fromTo(q("#${id}-sub"), { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${t.enter + 0.5});` : ""}
  ${b.button ? `tl.fromTo(q("#${id}-btn"), { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.5, ease: "back.out(1.4)" }, ${t.enter + 0.7});` : ""}`;
    return wrap(id, L, "", body, js);
  },

  // Overlay (no stage): one phrase in a dark pill over the footage.
  keyword(b, L, t) {
    const id = b.id, tp = L.top;
    const body = `
<div class="abs" style="left:${tp.x}px;top:${b.y ?? tp.y}px;width:${tp.w}px;display:flex;justify-content:center;">
  <div id="${id}-pill" class="serif" style="background:rgba(13,13,11,0.86);color:${C.creamText};font-size:${b.size ?? L.type.keyword}px;line-height:1.05;padding:${L.v ? "20px 34px 24px" : "20px 40px 24px"};border-radius:28px;text-align:center;max-width:${tp.w}px;">${rich(b.text, C.greenSoft)}</div>
</div>`;
    const js = `
  tl.fromTo(q("#${id}-pill"), { opacity: 0, scale: 0.86, filter: "blur(6px)" }, { opacity: 1, scale: 1, filter: "blur(0px)", duration: 0.4, ease: "back.out(1.6)" }, 0.02);
  tl.fromTo(q("#${id}-pill"), { opacity: 1 }, { opacity: 0, scale: 0.96, filter: "blur(6px)", duration: 0.2, ease: "power2.in", immediateRender: false }, ${t.exitOverlay});`;
    return wrap(id, L, "", body, js);
  },

  // Overlay: the video's purpose as an opening title over the footage.
  hook(b, L, t) {
    const id = b.id, tp = L.top;
    const body = `
<div id="${id}-scrim" class="abs" style="left:0;top:0;width:${L.W}px;height:${Math.round(L.H * (L.v ? 0.42 : 0.55))}px;background:linear-gradient(180deg, rgba(8,8,7,0.72) 0%, rgba(8,8,7,0.45) 55%, rgba(8,8,7,0) 100%);" data-layout-ignore></div>
<div id="${id}-box" class="abs" style="left:${tp.x}px;top:${tp.y}px;width:${tp.w}px;">
  ${b.kicker ? `<div id="${id}-k" class="kicker" style="color:${C.greenSoft};font-size:${L.type.kicker}px;margin-bottom:18px;">${esc(b.kicker)}</div>` : ""}
  <div class="serif" style="color:${C.creamText};font-size:${b.size ?? L.type.hook}px;line-height:1.02;">${richWords(b.text, `${id}-w`, C.pinkSoft)}</div>
</div>`;
    const js = `
  tl.fromTo(q("#${id}-scrim"), { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "power2.out" }, 0);
  ${b.kicker ? `tl.fromTo(q("#${id}-k"), { opacity: 0 }, { opacity: 1, duration: 0.25 }, 0.05);` : ""}
  tl.fromTo(qa(".${id}-w"), { opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.13, stagger: 0.067, ease: "power2.out" }, 0.1);
  tl.fromTo(q("#${id}-box"), { opacity: 1 }, { opacity: 0, filter: "blur(6px)", duration: 0.22, ease: "power2.in", immediateRender: false }, ${t.exitOverlay});
  tl.fromTo(q("#${id}-scrim"), { opacity: 1 }, { opacity: 0, duration: 0.3, ease: "power2.in", immediateRender: false }, ${t.exitOverlay});`;
    return wrap(id, L, "", body, js);
  },
};

export const STAGE_TYPES = new Set(["stat", "bars", "phone", "list", "quote", "cta"]);
export const OVERLAY_TYPES = new Set(["keyword", "hook"]);

// Caption groups: 1 group on screen at a time, active word lit green.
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

export function captionsScene(id, L, groups, duration, emphasis = []) {
  const emph = new Set(emphasis.map((e) => e.toLowerCase()));
  const isEmph = (t) => {
    const b = t.toLowerCase().replace(/[^\p{L}\p{N}£%]/gu, "");
    return emph.has(b) || /^[£$€]?\d/.test(t);
  };
  const html = groups
    .map((g, k) => `  <div id="cg${k}" class="cg"><span class="pill">${g.words
      .map((w, j) => `<span id="cw${k}_${j}" class="cw${isEmph(w.text) ? " em" : ""}">${esc(w.text)}</span>`)
      .join(" ")}</span></div>`)
    .join("\n");
  const css = `
  #root .cg { position: absolute; left: 0; right: 0; bottom: ${L.cap.bottom}px; text-align: center; opacity: 0; visibility: hidden; overflow: visible; }
  #root .pill { display: inline-block; max-width: ${L.cap.maxW}px; background: rgba(13,13,11,0.80); color: ${C.creamText}; font-family: "ND Sans"; font-weight: 700; font-size: ${L.cap.size}px; line-height: 1.18; letter-spacing: -0.01em; padding: ${L.v ? "12px 26px 14px" : "10px 26px 12px"}; border-radius: 20px; }
  #root .cw.em { color: ${C.pinkSoft}; }`;
  const js = groups
    .map((g, k) => {
      const lines = [
        `tl.set("#cg${k}", { visibility: "visible" }, ${g.start.toFixed(3)});`,
        `tl.fromTo("#cg${k}", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.12, ease: "power2.out" }, ${g.start.toFixed(3)});`,
      ];
      g.words.forEach((w, j) => {
        const nextStart = g.words[j + 1]?.start ?? g.end;
        const base = isEmph(w.text) ? C.pinkSoft : C.creamText;
        lines.push(`tl.fromTo("#cw${k}_${j}", { color: "${base}" }, { color: "${C.greenSoft}", duration: ${Math.max(0.001, Math.min(0.06, nextStart - w.start - 0.005)).toFixed(3)}, immediateRender: false }, ${w.start.toFixed(3)});`);
        if (j < g.words.length - 1) lines.push(`tl.set("#cw${k}_${j}", { color: "${base}" }, ${nextStart.toFixed(3)});`);
      });
      lines.push(`tl.to("#cg${k}", { opacity: 0, duration: 0.1, ease: "power2.in" }, ${(g.end - 0.1).toFixed(3)});`);
      lines.push(`tl.set("#cg${k}", { opacity: 0, visibility: "hidden" }, ${g.end.toFixed(3)});`);
      return "  " + lines.join("\n  ");
    })
    .join("\n");
  return `<template>
<style>
  @font-face { font-family: "ND Sans"; src: url("assets/fonts/InstrumentSans-Bold.ttf"); font-weight: 700; }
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
