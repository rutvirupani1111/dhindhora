// The eleven scenes. Every draw is a pure function of its arguments: no Date.now, no Math.random.
// Each scene draws the shapes and words its layout lock placed; nothing is positioned here that the lock did not
// measure, so no word can leave its card or land on another.
import type { Box, Brief, LayoutLock, Scene, TextBlock } from "./core";
import { INK_DARK, INK_LIGHT, clamp, contrast, daysUntil, easeInOut, easeOut, fnv1a, formatNumber, graphemesSafe, lerp, mulberry32, prog } from "./core";
import { LINE_H, dims, fontString, lineWidth, padFor, safeArea, sceneNumbers, scenePhoto, scenePoints, type Measure, type Rect } from "./layout";
import { FALLBACK, textOn, type Palette } from "./styles";

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** Images a frame may draw. Photos are keyed by their hash; a missing one draws a parcel in its place. */
export type Assets = { logo?: CanvasImageSource | null; photos?: Record<string, CanvasImageSource | null | undefined> };
/** Called for every block drawn, with the colours it was drawn in: the overflow check listens here. */
export type Trace = (key: string, b: TextBlock, fill: string, bg: string, alpha: number) => void;
export type R = {
  ctx: Ctx; W: number; H: number; S: Rect; p: Palette; scene: Scene; brief: Brief; lock: LayoutLock;
  t: number; dur: number; detail: 0 | 1 | 2; assets: Assets; rng: () => number; seed: number;
  /** The viewer's date in India (YYYY-MM-DD), for the countdown. */
  today: string; trace?: Trace;
};

/** How long each scene takes to move in, in ms. The rest of the scene holds still so it can be read. */
export function revealMs(scene: Scene, b: Brief): number {
  switch (scene.type) {
    case "shutter": return 1300;
    case "kite": case "magazine": return 500 + Math.min(6, Math.max(1, scenePoints(scene, b).length)) * 230;
    case "meter": return 1500;
    case "ladoo": return 1500;
    case "phone": return 1100;
    case "seal": return 1100;
    case "price": return 1400;
    case "countdown": return 1200;
    case "end": return 1200;
    case "photo": return 1000;
  }
}

// ---------- shared painters ----------
function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
const rect = (R: R, k: string): Box | undefined => R.lock.rects?.[k];

/** One card, in the style's own finish. Always fully opaque, so the text on it reads against exactly this fill. */
function card(R: R, b: Box, fill: string, i = 0) {
  const { ctx, p } = R;
  const [x, y, w, h] = b;
  const id = p.s.id;
  ctx.save();
  if (id === "truck") {
    ctx.fillStyle = INK_DARK; rr(ctx, x + 10, y + 10, w, h, 20); ctx.fill();
    ctx.fillStyle = fill; rr(ctx, x, y, w, h, 20); ctx.fill();
    ctx.strokeStyle = INK_DARK; ctx.lineWidth = 4; ctx.stroke();
  } else if (id === "cinema") {
    ctx.fillStyle = INK_DARK; rr(ctx, x + 12, y + 12, w, h, 10); ctx.fill();
    ctx.fillStyle = fill; rr(ctx, x, y, w, h, 10); ctx.fill();
  } else if (id === "kirana") {
    ctx.fillStyle = fill; rr(ctx, x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = p.a[(i + 0) % 3] === fill ? p.ink : p.a[0]; ctx.lineWidth = 5; rr(ctx, x + 10, y + 10, w - 20, h - 20, 8); ctx.stroke();
  } else if (id === "akhbaar") {
    ctx.fillStyle = fill; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = p.ink; ctx.lineWidth = 3; ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = p.a[0]; ctx.fillRect(x, y, w, 10);
  } else {
    ctx.fillStyle = fill; rr(ctx, x, y, w, h, 26); ctx.fill();
    ctx.strokeStyle = p.a[i % 3]; ctx.lineWidth = 5; rr(ctx, x + 2, y + 2, w - 4, h - 4, 24); ctx.stroke();
  }
  ctx.restore();
}
/** The fill of the i-th card in a set: truck art paints each in its own colour; the other looks use their panel. */
function cardFill(R: R, i: number) {
  const { p } = R;
  if (p.s.id === "truck") return p.a[i % 3];
  if (p.s.id === "cinema") return "#FFF6E4";
  if (p.s.id === "akhbaar") return "#F7F2E6";
  return p.panel;
}

export function background(R: R) {
  const { ctx, W, H, p, detail } = R;
  ctx.fillStyle = p.ground; ctx.fillRect(0, 0, W, H);
  if (detail < 1) return;
  const rng = mulberry32(fnv1a(p.s.id) ^ 77);
  ctx.save();
  switch (p.s.texture) {
    case "enamel": {
      // chipped enamel: a few darker chips along the very edges, never behind the words
      ctx.fillStyle = p.panel;
      for (let i = 0; i < 40; i++) {
        const side = Math.floor(rng() * 4);
        const along = rng();
        const x = side === 0 ? along * W : side === 1 ? W - rng() * 40 : side === 2 ? along * W : rng() * 40;
        const y = side === 0 ? rng() * 40 : side === 1 ? along * H : side === 2 ? H - rng() * 40 : along * H;
        const r = 4 + rng() * 10;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; const rr2 = r * (0.6 + rng() * 0.6); ctx.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
        ctx.fill();
      }
      break;
    }
    case "halftone": {
      ctx.fillStyle = p.a[0]; ctx.globalAlpha = 0.12;
      const step = 26;
      for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
        const d = Math.hypot(x - W, y - H) / Math.hypot(W, H);
        const r = Math.max(0, (0.4 - d) * 22);
        if (r > 0.5) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
      }
      break;
    }
    case "chips": {
      ctx.fillStyle = "#c9c4b0";
      for (const [x, y] of [[40, 40], [W - 40, 40], [40, H - 40], [W - 40, H - 40]]) {
        ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#6e6a5c"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x - 9, y); ctx.lineTo(x + 9, y); ctx.stroke();
      }
      break;
    }
    case "columns": break;
    case "brick": {
      ctx.strokeStyle = "rgba(246,233,210,.05)"; ctx.lineWidth = 3;
      const bh = 54, bw = 120;
      for (let y = 0, row = 0; y < H; y += bh, row++) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
        for (let x = row % 2 ? bw / 2 : 0; x < W; x += bw) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + bh); ctx.stroke(); }
      }
      break;
    }
  }
  ctx.restore();
}

export function border(R: R) {
  const { ctx, W, H, p, detail } = R;
  if (detail < 1) return;
  ctx.save();
  switch (p.s.border) {
    case "lotus": {
      const m = 22, step = 54;
      const petal = (x: number, y: number, ang: number, col: string) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = col;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-13, -11, 0, -24); ctx.quadraticCurveTo(13, -11, 0, 0); ctx.fill(); ctx.restore();
      };
      let i = 0;
      for (let x = step / 2; x < W; x += step, i++) { petal(x, m + 10, 0, p.a[i % 3]); petal(x, H - m - 10, Math.PI, p.a[(i + 1) % 3]); }
      i = 0;
      for (let y = step * 1.5; y < H - step; y += step, i++) { petal(m + 10, y, -Math.PI / 2, p.a[i % 3]); petal(W - m - 10, y, Math.PI / 2, p.a[(i + 2) % 3]); }
      break;
    }
    case "rule": {
      ctx.strokeStyle = p.ink; ctx.lineWidth = 4; ctx.strokeRect(24, 24, W - 48, H - 48);
      ctx.lineWidth = 2; ctx.strokeRect(36, 36, W - 72, H - 72);
      break;
    }
    case "column": {
      ctx.fillStyle = p.ink; ctx.fillRect(40, 30, W - 80, 8); ctx.fillRect(40, 44, W - 80, 3);
      ctx.fillRect(40, H - 47, W - 80, 3); ctx.fillRect(40, H - 38, W - 80, 8);
      break;
    }
    case "tube": {
      ctx.lineWidth = 6; ctx.strokeStyle = p.a[1]; rr(ctx, 24, 24, W - 48, H - 48, 40); ctx.stroke();
      break;
    }
    case "drop": break;
  }
  ctx.restore();
}

const baseK = new Map<string, number>();
/** Forgets what was measured with stand-in letters, once the real fonts have arrived. */
export function fontsChanged() { baseK.clear(); }
/** Where the baseline sits in a line box, from the font's own ascent and descent, so every script stays centred. */
function baselineK(ctx: Ctx, font: string) {
  const hit = baseK.get(font); if (hit !== undefined) return hit;
  ctx.font = font;
  const m = ctx.measureText("Hg") as TextMetrics & { fontBoundingBoxAscent?: number; fontBoundingBoxDescent?: number };
  const px = parseFloat(font.split("px")[0].split(" ").pop() || "40") || 40;
  const k = m.fontBoundingBoxAscent ? clamp((m.fontBoundingBoxAscent - (m.fontBoundingBoxDescent || 0)) / 2 / px, 0.24, 0.4) : 0.33;
  baseK.set(font, k);
  return k;
}

export type DrawOpts = {
  color?: string; bg?: string; alpha?: number; dx?: number; dy?: number; scale?: number;
  wordFx?: (i: number, n: number) => { a: number; dy: number; s: number }; emphasis?: string;
};
/** Draws a text block inside its box, clipped to it. Word-level reveal (0..1 per word) lets scenes animate word by word. */
export function drawTB(R: R, b: TextBlock | undefined, o: DrawOpts = {}, key = "") {
  if (!b || !b.lines.length) return;
  const { ctx, p } = R;
  const bg = o.bg ?? p.ground;
  const color = textOn(o.color ?? p.ink, bg);
  const alpha = o.alpha ?? 1;
  if (alpha <= 0) return;
  R.trace?.(key, b, color, bg, alpha);
  const [bx, by, bw, bh] = b.box;
  const lh = b.px * LINE_H * padFor(b.lines.join(" "));
  let top = by + (bh - b.lines.length * lh) / 2;
  const font = fontString(b.px, b.family, b.weight);
  const k = baselineK(ctx, font);
  ctx.save();
  ctx.globalAlpha *= alpha;
  if (o.scale && o.scale !== 1) {
    const cx = bx + bw / 2, cy = by + bh / 2;
    ctx.translate(cx, cy); ctx.scale(o.scale, o.scale); ctx.translate(-cx, -cy);
  }
  ctx.translate(o.dx ?? 0, o.dy ?? 0);
  // the clip only stops a word that did not fit; it leaves room above and below the line box for Hindi's stacked
  // letters (ड्डू, द्ध) and matras, and at each end for a last letter whose ink reaches past its own width (काजू)
  const vpad = Math.max(6, b.px * 0.4), hpad = Math.max(6, b.px * 0.25);
  ctx.beginPath(); ctx.rect(bx - hpad, by - vpad, bw + 2 * hpad, bh + 2 * vpad); ctx.clip();
  ctx.font = font;
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  const measure: Measure = (f, t) => { ctx.font = f; return { w: ctx.measureText(t).width, asc: 0, desc: 0 }; };
  const gap = b.gap ?? ctx.measureText(" ").width;
  const em = (o.emphasis || "").trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const words: { s: string; x: number; y: number; w: number }[] = [];
  for (const line of b.lines) {
    const lw = lineWidth(line, font, gap, measure);
    let x = b.align === "center" ? bx + (bw - lw) / 2 : bx;
    const y = top + lh / 2 + b.px * k;
    for (const w of line.split(" ").filter(Boolean)) {
      const ww = measure(font, w).w;
      words.push({ s: w, x, y, w: ww });
      x += ww + gap;
    }
    top += lh;
  }
  ctx.font = font;
  const n = words.length;
  words.forEach((w, i) => {
    const fx = o.wordFx ? o.wordFx(i, n) : { a: 1, dy: 0, s: 1 };
    if (fx.a <= 0) return;
    ctx.save();
    ctx.globalAlpha *= clamp(fx.a);
    if (fx.s !== 1) { ctx.translate(w.x + w.w / 2, w.y - b.px * 0.35); ctx.scale(fx.s, fx.s); ctx.translate(-(w.x + w.w / 2), -(w.y - b.px * 0.35)); }
    const isEm = em && w.s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") === em;
    const fill = isEm && contrast(p.a[0], bg) >= 4.5 ? p.a[0] : color;
    const y = w.y + fx.dy;
    if (p.s.border === "drop" && b.px >= 64 && b.family === p.s.fonts.display) {
      // the poster's printed drop shadow, in whichever ink is not the text's
      ctx.fillStyle = fill === INK_DARK ? "rgba(215,38,30,.9)" : INK_DARK;
      ctx.fillText(w.s, w.x + b.px * 0.04, y + b.px * 0.04);
    }
    ctx.fillStyle = fill; ctx.fillText(w.s, w.x, y);
    ctx.restore();
  });
  ctx.restore();
}
export function drawBlock(R: R, key: string, o: DrawOpts = {}) { drawTB(R, R.lock.blocks[key], o, key); }

/** One line of changing text (a count-up) inside a fixed box: shrinks if the running value is wider than the final one. */
function drawLive(R: R, key: string, s: string, o: DrawOpts = {}) {
  const b = R.lock.blocks[key]; if (!b) return;
  const { ctx } = R;
  let px = b.px;
  ctx.save();
  ctx.font = fontString(px, b.family, b.weight);
  const w = ctx.measureText(s).width;
  if (w > b.box[2]) px = Math.floor(px * (b.box[2] / w));
  ctx.restore();
  drawTB(R, { ...b, px, lines: [s], gap: undefined }, o, key);
}

/** A tick in a circle, or for truck art a small kite: the mark at the start of each highlight card. */
function icon(R: R, b: Box | undefined, fill: string, i: number) {
  if (!b) return;
  const { ctx, p } = R;
  const [x, y, w] = b, r = w / 2, cx = x + r, cy = y + r;
  const ink = textOn(INK_DARK, fill);
  ctx.save();
  if (p.s.id === "truck") {
    const kc = fill === "#F2B705" ? "#D7261E" : "#F2B705";
    ctx.fillStyle = kc; ctx.strokeStyle = INK_DARK; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.72, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r * 0.72, cy); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r); ctx.moveTo(cx - r * 0.72, cy); ctx.lineTo(cx + r * 0.72, cy); ctx.lineWidth = 2; ctx.stroke();
  } else {
    const c = p.a[i % 3] === fill ? (p.a[(i + 1) % 3]) : p.a[i % 3];
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = textOn(ink === INK_DARK ? INK_DARK : INK_LIGHT, c); ctx.lineWidth = Math.max(4, r * 0.18); ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(cx - r * 0.42, cy + r * 0.02); ctx.lineTo(cx - r * 0.1, cy + r * 0.34); ctx.lineTo(cx + r * 0.46, cy - r * 0.3); ctx.stroke();
  }
  ctx.restore();
}

// ---------- 1. Title ----------
function shutter(R: R) {
  const { ctx, p, t, scene } = R;
  const v = scene.variant;
  const head = R.lock.blocks.head;
  const n = head ? head.lines.join(" ").split(/\s+/).length : 1;
  const per = Math.min(140, 560 / Math.max(1, n));
  const start = 100;
  // each word fades in where it will stay: it never grows past its own size or crosses another line
  drawBlock(R, "head", {
    emphasis: scene.text.em || "",
    wordFx: (i) => {
      const q = easeOut(prog(t, start + i * per, v === 1 ? 300 : 380));
      if (v === 1) return { a: q, dy: 0, s: lerp(0.88, 1, q) };
      if (v === 2) return { a: q, dy: 0, s: 1 };
      return { a: q, dy: (1 - q) * 28, s: 1 };
    },
  });
  const rule = rect(R, "rule");
  const subStart = start + n * per + 120;
  if (rule) {
    const q = easeOut(prog(t, subStart - 100, 400));
    const [x, y, w, h] = rule;
    ctx.fillStyle = p.a[0] === p.ground ? p.ink : p.a[0];
    ctx.fillRect(x + (w * (1 - q)) / 2, y, w * q, h);
  }
  const sq = easeOut(prog(t, subStart, 420));
  drawBlock(R, "sub", { alpha: sq, dy: (1 - sq) * 20 });
}

// ---------- 2. Highlights: one card per good thing (kite and magazine) ----------
/** The clear space between card i and the nearest card above or below it in the same column. */
function room(R: R, i: number, n: number) {
  const a = rect(R, "card" + i); if (!a) return 0;
  let gap = Infinity;
  for (let j = 0; j < n; j++) {
    const b = j === i ? undefined : rect(R, "card" + j);
    if (!b || b[0] >= a[0] + a[2] || a[0] >= b[0] + b[2]) continue;
    gap = Math.min(gap, b[1] >= a[1] + a[3] ? b[1] - (a[1] + a[3]) : a[1] >= b[1] + b[3] ? a[1] - (b[1] + b[3]) : 0);
  }
  return gap;
}
function points(R: R) {
  const { ctx, t, scene } = R;
  const n = Math.max(1, scenePoints(scene, R.brief).length);
  const stagger = Math.min(230, 900 / n);
  const mag = scene.type === "magazine";
  const v = scene.variant;
  for (let i = 0; i < n; i++) {
    const cb = rect(R, "card" + i); if (!cb) continue;
    const q = prog(t, 150 + i * stagger, 520);
    if (q <= 0) continue;
    const e = easeOut(q);
    const fill = cardFill(R, i);
    const [x, y, w, h] = cb;
    ctx.save();
    // every card comes in at its own place: a short rise or drop while it fades in, a slight grow, or a page turn.
    // The move is shorter than the gap between cards (less the card's shadow) and never bounces past it, so no card
    // crosses another.
    const cx = x + w / 2, cy = y + h / 2;
    const move = Math.min(24, Math.max(0, room(R, i, n) - 14));
    let a = e;
    if (!mag && v === 0) ctx.translate(0, (1 - e) * move);
    else if (!mag && v === 1) ctx.translate(0, (1 - e) * -move);
    else if (mag && v === 2) { const s = Math.max(0.02, Math.cos((1 - e) * Math.PI / 2)); ctx.translate(cx, cy); ctx.scale(s, 1); ctx.translate(-cx, -cy); a = clamp(q * 2); }
    else { const s = lerp(0.94, 1, e); ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy); }
    ctx.globalAlpha *= a;
    card(R, cb, fill, i);
    icon(R, rect(R, "icon" + i), fill, i);
    drawBlock(R, "p" + i, { bg: fill, color: INK_DARK });
    ctx.restore();
  }
}

// ---------- 3. Numbers ----------
function meter(R: R) {
  const { ctx, p, t, scene, brief } = R;
  const nums = sceneNumbers(scene, brief);
  nums.forEach((num, i) => {
    const cb = rect(R, "cell" + i); if (!cb) return;
    const pop = easeOut(prog(t, i * 180, 450));
    if (pop <= 0) return;
    const v = scene.variant;
    const fill = v === 1 ? INK_DARK : v === 2 ? p.a[i % 3] : cardFill(R, i);
    const [x, y, w, h] = cb;
    ctx.save();
    // grows to its own size and no further, so it never covers the next cell
    const cx = x + w / 2, cy = y + h / 2, s = lerp(0.9, 1, pop);
    ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy);
    ctx.globalAlpha *= pop;
    card(R, cb, fill, i);
    const q = easeOut(prog(t, 200 + i * 180, 1100));
    const shown = formatNumber(num, num.value * q, brief.lang);
    drawLive(R, "_v" + i, shown, { bg: fill, color: v === 1 ? "#F2B705" : INK_DARK });
    drawBlock(R, "lab" + i, { bg: fill, color: v === 1 ? INK_LIGHT : INK_DARK, alpha: easeOut(prog(t, 500 + i * 180, 400)) });
    ctx.restore();
  });
}

// ---------- 4. Chart: bars in exact proportion, every value printed ----------
function ladoo(R: R) {
  const { ctx, p, t, scene, brief } = R;
  const nums = sceneNumbers(scene, brief).filter((n) => n.value >= 0);
  const v = scene.variant;
  const base = rect(R, "base");
  if (base && v !== 1) { ctx.fillStyle = p.ink; ctx.fillRect(base[0], base[1], base[2], base[3]); }
  nums.forEach((num, i) => {
    const b = rect(R, "bar" + i); if (!b) return;
    const q = easeOut(prog(t, 150 + i * 150, 900));
    const [x, y, w, h] = b;
    const fill = p.a[i % 3];
    ctx.save();
    if (v === 1) {
      const ww = w * q;
      if (ww > 0) { ctx.fillStyle = fill; rr(ctx, x, y, ww, h, Math.min(16, h / 3)); ctx.fill(); ctx.strokeStyle = INK_DARK; ctx.lineWidth = 3; ctx.stroke(); }
    } else {
      const hh = h * q;
      if (hh > 0) {
        ctx.fillStyle = fill; rr(ctx, x, y + h - hh, w, hh, v === 2 ? Math.min(w / 2, hh) : Math.min(10, hh)); ctx.fill();
        ctx.strokeStyle = INK_DARK; ctx.lineWidth = 3; ctx.stroke();
      }
    }
    ctx.restore();
    drawBlock(R, "_v" + i, { alpha: prog(t, 750 + i * 150, 300) });
    drawBlock(R, "lab" + i, { alpha: easeOut(prog(t, 250 + i * 150, 400)) });
  });
}

// ---------- 5. Order online: a generic phone showing the shop's page ----------
function phone(R: R) {
  const { ctx, p, t, scene } = R;
  const pb = rect(R, "phone");
  if (pb) {
    const [x, y, w, h] = pb;
    const enter = easeOut(prog(t, 0, 600));
    ctx.save();
    // the phone rises a little into its own place as it fades in; it never passes over the words beside it
    ctx.translate(0, (1 - enter) * 40);
    ctx.globalAlpha *= enter;
    ctx.fillStyle = INK_DARK; rr(ctx, x + 12, y + 12, w, h, w * 0.12); ctx.fill();
    ctx.fillStyle = "#2a2926"; rr(ctx, x, y, w, h, w * 0.12); ctx.fill();
    const m = w * 0.06;
    ctx.fillStyle = INK_LIGHT; rr(ctx, x + m, y + m, w - 2 * m, h - 2 * m, w * 0.08); ctx.fill();
    const head = rect(R, "phead");
    if (head) { ctx.fillStyle = p.a[0]; ctx.fillRect(head[0], head[1], head[2], head[3]); drawBlock(R, "_pn", { bg: p.a[0], color: INK_LIGHT }); }
    // three rows of the shop's page, as shapes only: the words are said beside the phone, at a size people can read
    const rowsTop = (head ? head[1] + head[3] : y + m) + 24;
    const cta = rect(R, "pcta");
    const rowsBottom = (cta ? cta[1] : y + h - m) - 24;
    const rh = Math.min(90, (rowsBottom - rowsTop - 32) / 3);
    for (let k = 0; k < 3; k++) {
      const q = easeOut(prog(t, 350 + k * 140, 360));
      const yy = rowsTop + k * (rh + 16) + (scene.variant === 1 ? (1 - q) * 16 : 0);
      ctx.save();
      ctx.globalAlpha *= q;
      ctx.fillStyle = k % 2 ? "#EADBC0" : "#F1E3C9"; rr(ctx, x + m + 16, yy, w - 2 * m - 32, rh, 12); ctx.fill();
      ctx.fillStyle = p.a[(k + 1) % 3]; ctx.beginPath(); ctx.arc(x + m + 16 + rh / 2, yy + rh / 2, rh * 0.26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#cdbb98"; rr(ctx, x + m + 16 + rh, yy + rh * 0.36, (w - 2 * m - 32 - rh) * 0.7, rh * 0.28, 6); ctx.fill();
      ctx.restore();
    }
    if (cta) {
      if (scene.variant === 2) {
        // a soft ring spreads from behind the button once; the button and its words are drawn over it
        const q = prog(t, 900, 500);
        if (q > 0 && q < 1) {
          ctx.save(); ctx.globalAlpha *= 1 - q; ctx.strokeStyle = p.a[0]; ctx.lineWidth = 6;
          rr(ctx, cta[0] - q * 18, cta[1] - q * 18, cta[2] + q * 36, cta[3] + q * 36, cta[3] / 2 + q * 18); ctx.stroke(); ctx.restore();
        }
      }
      ctx.fillStyle = "#F2B705"; rr(ctx, cta[0], cta[1], cta[2], cta[3], cta[3] / 2); ctx.fill();
      ctx.strokeStyle = INK_DARK; ctx.lineWidth = 4; ctx.stroke();
      drawBlock(R, "_pc", { bg: "#F2B705", color: INK_DARK });
    }
    ctx.restore();
  }
  const tq = easeOut(prog(t, 200, 500));
  drawBlock(R, "title", { alpha: tq, dy: (1 - tq) * -30 });
  drawBlock(R, "line", { alpha: easeOut(prog(t, 600, 500)) });
}

// ---------- 6. Logo seal ----------
function seal(R: R) {
  const { ctx, p, t, scene, brief } = R;
  const sb = rect(R, "seal");
  if (sb) {
    const [x, y, w] = sb, rad = w / 2, cx = x + rad, cy = y + rad;
    const v = scene.variant;
    let s = 1, rot = 0, a = 1;
    // the seal settles into its own circle before the name below it appears, and never grows past it
    if (v === 0) { const q = easeOut(prog(t, 0, 420)); s = lerp(0.8, 1, q); a = q; }
    else if (v === 1) { const q = easeOut(prog(t, 0, 600)); s = lerp(0.6, 1, q); rot = (1 - q) * -0.8; a = q; }
    else {
      // bulbs light one by one around a slightly smaller seal, all inside the seal's own square, so none reaches the name
      s = 0.82;
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * Math.PI * 2;
        ctx.fillStyle = t > k * 50 ? "#F2B705" : "#5b5346";
        ctx.beginPath(); ctx.arc(cx + Math.cos(ang) * rad * 0.92, cy + Math.sin(ang) * rad * 0.92, Math.max(6, rad * 0.05), 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.save(); ctx.globalAlpha = a; ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(Math.max(0.01, s), Math.max(0.01, s));
    const wax = p.a[0];
    ctx.fillStyle = INK_DARK; ctx.beginPath(); ctx.arc(10, 10, rad * 0.98, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = wax; ctx.beginPath(); ctx.arc(0, 0, rad * 0.98, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = textOn(INK_LIGHT, wax); ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, rad * 0.84, 0, Math.PI * 2); ctx.stroke();
    if (R.assets.logo && brief.logo) {
      // the logo sits on a light disc, so a dark logo never vanishes into the wax
      ctx.fillStyle = "#FFFDF7"; ctx.beginPath(); ctx.arc(0, 0, rad * 0.74, 0, Math.PI * 2); ctx.fill();
      const lw = brief.logo.w || 1, lh = brief.logo.h || 1, k = (rad * 1.0) / Math.max(lw, lh);
      ctx.drawImage(R.assets.logo, (-lw * k) / 2, (-lh * k) / 2, lw * k, lh * k);
    } else {
      const words = (brief.name || "").trim().split(/\s+/).filter(Boolean);
      const mono = words.slice(0, 2).map((x) => graphemesSafe(x)[0] || "").join("").toUpperCase() || "•";
      ctx.fillStyle = textOn(INK_LIGHT, wax);
      let px = rad * 0.8;
      ctx.font = `400 ${px}px 'Rozha One',${FALLBACK},serif`;
      const mw = ctx.measureText(mono).width;
      if (mw > rad * 1.2) { px *= (rad * 1.2) / mw; ctx.font = `400 ${px}px 'Rozha One',${FALLBACK},serif`; }
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(mono, 0, px * 0.06);
    }
    ctx.restore();
  }
  const nq = easeOut(prog(t, 500, 500));
  drawBlock(R, "name", { alpha: nq, dy: (1 - nq) * 30 });
}

// ---------- 7. Offer price: the old price struck out, the new one on a tag, the saving beside it ----------
function price(R: R) {
  const { ctx, p, t, scene } = R;
  drawBlock(R, "head", { alpha: easeOut(prog(t, 0, 350)) });
  const ob = R.lock.blocks._old;
  if (ob) {
    drawBlock(R, "_old", { alpha: easeOut(prog(t, 0, 300)), color: p.ink });
    const q = easeInOut(prog(t, 350, 380));
    if (q > 0) {
      ctx.save();
      ctx.font = fontString(ob.px, ob.family, ob.weight);
      const ow = ctx.measureText(ob.lines[0] || "").width;
      const [bx, by, bw, bh] = ob.box;
      const cx = bx + bw / 2, cy = by + bh / 2;
      const x0 = cx - ow * 0.55, x1 = cx + ow * 0.55;
      ctx.strokeStyle = p.a[0] === p.ground ? p.ink : p.a[0]; ctx.lineCap = "round"; ctx.lineWidth = Math.max(8, ob.px * 0.09);
      ctx.beginPath(); ctx.moveTo(x0, cy + bh * 0.18); ctx.lineTo(lerp(x0, x1, q), lerp(cy + bh * 0.18, cy - bh * 0.18, q)); ctx.stroke();
      ctx.restore();
    }
  }
  const tb = rect(R, "tag");
  if (tb) {
    const q = prog(t, 600, 520);
    if (q > 0) {
      const [x, y, w, h] = tb;
      const fill = "#F2B705";
      ctx.save();
      const cx = x + w / 2, cy = y + h / 2;
      // the tag grows in its own slot and never passes over the heading or the old price
      if (scene.variant === 2) { const s = Math.max(0.03, Math.abs(Math.cos(Math.PI / 2 * (1 - clamp(q * 1.2))))); ctx.translate(cx, cy); ctx.scale(s, 1); ctx.translate(-cx, -cy); }
      else { const s = lerp(0.9, 1, easeOut(q)); ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy); ctx.globalAlpha *= clamp(q * 2.5); }
      ctx.fillStyle = INK_DARK; rr(ctx, x + 12, y + 12, w, h, 22); ctx.fill();
      ctx.fillStyle = fill; rr(ctx, x, y, w, h, 22); ctx.fill();
      ctx.strokeStyle = INK_DARK; ctx.lineWidth = 4; ctx.stroke();
      ctx.fillStyle = INK_DARK; ctx.beginPath(); ctx.arc(x + 24, y + 24, 8, 0, Math.PI * 2); ctx.fill();
      drawBlock(R, "tag", { bg: fill, color: INK_DARK });
      drawBlock(R, "_new", { bg: fill, color: INK_DARK });
      ctx.restore();
    }
  }
  const bb = rect(R, "badge");
  if (bb) {
    const q = easeOut(prog(t, 1000, 380));
    if (q > 0) {
      const [x, y, w, h] = bb;
      const fill = p.a[0] === "#F2B705" ? "#D7261E" : p.a[0];
      ctx.save();
      // the saving grows in its own slot under the tag, never past its size
      const cx = x + w / 2, cy = y + h / 2, s = lerp(0.85, 1, q);
      ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy);
      ctx.globalAlpha *= q;
      ctx.fillStyle = INK_DARK; rr(ctx, x + 8, y + 8, w, h, h / 2); ctx.fill();
      ctx.fillStyle = fill; rr(ctx, x, y, w, h, h / 2); ctx.fill();
      drawBlock(R, "_pct", { bg: fill, color: INK_LIGHT });
      ctx.restore();
    }
  }
}

// ---------- 8. Countdown: counted from the viewer's date, so it is right on the day it is watched ----------
function countdown(R: R) {
  const { ctx, p, t, scene, brief } = R;
  const ends = brief.offer?.endsOn;
  const d = ends ? daysUntil(ends, R.today) : -1;
  if (d <= 1) {
    const key = d < 0 ? "_ended" : d === 0 ? "_today" : "_tomorrow";
    const q = easeOut(prog(t, 0, 500));
    drawBlock(R, key, { alpha: q, scale: lerp(0.92, 1, q), color: d < 0 ? p.ink : p.ink });
    return;
  }
  drawBlock(R, "head", { alpha: easeOut(prog(t, 0, 400)) });
  const area = rect(R, "digits");
  if (area) {
    const s = String(d);
    const [ax, ay, aw, ah] = area;
    const g = Math.min(30, aw * 0.03);
    const ch = Math.min(ah, ((aw - g * (s.length - 1)) / s.length) * 1.3);
    const cw = ch / 1.3;
    const total = s.length * cw + (s.length - 1) * g;
    const x0 = ax + (aw - total) / 2, y0 = ay + (ah - ch) / 2;
    [...s].forEach((digit, i) => {
      const x = x0 + i * (cw + g);
      const q = prog(t, 250 + i * 160, 520);
      const fill = scene.variant === 2 ? p.a[1] : INK_DARK;
      ctx.save();
      if (scene.variant === 2) {
        ctx.fillStyle = INK_DARK; rr(ctx, x + 10, y0 + 10, cw, ch, 8); ctx.fill();
        ctx.fillStyle = fill; rr(ctx, x, y0, cw, ch, 8); ctx.fill();
        ctx.fillStyle = p.ground; for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.arc(x, y0 + ch * (0.15 + k * 0.14), Math.max(5, cw * 0.04), 0, Math.PI * 2); ctx.fill(); }
      } else {
        ctx.fillStyle = "#000"; rr(ctx, x + 10, y0 + 10, cw, ch, 16); ctx.fill();
        ctx.fillStyle = fill; rr(ctx, x, y0, cw, ch, 16); ctx.fill();
        if (scene.variant === 1) { ctx.fillStyle = p.a[0]; rr(ctx, x, y0, cw, ch * 0.18, 16); ctx.fill(); ctx.fillRect(x, y0 + ch * 0.09, cw, ch * 0.09); }
        ctx.strokeStyle = p.s.id === "neon" ? p.a[1] : INK_LIGHT; ctx.globalAlpha = 0.25; ctx.lineWidth = 2; rr(ctx, x, y0, cw, ch, 16); ctx.stroke(); ctx.globalAlpha = 1;
        // the flip card's seam sits on the card, behind the digit, so it never crosses the number
        if (scene.variant === 0 && q > 0) { ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(x, y0 + ch / 2 - 2, cw, 4); }
      }
      const px = ch * 0.66;
      ctx.font = `400 ${px}px 'Rozha One',${FALLBACK},serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = textOn(INK_LIGHT, fill);
      const sy = scene.variant === 0 ? Math.max(0.05, easeOut(q)) : 1;
      ctx.translate(x + cw / 2, y0 + ch / 2 + (scene.variant === 1 ? ch * 0.08 : 0)); ctx.scale(1, sy); ctx.globalAlpha = scene.variant === 0 ? (q > 0 ? 1 : 0) : easeOut(q);
      ctx.fillText(digit, 0, px * 0.05);
      ctx.restore();
    });
  }
  drawBlock(R, "label", { alpha: easeOut(prog(t, 600, 400)) });
}

// ---------- 9. Contact card ----------
function endCard(R: R) {
  const { ctx, p, t, scene } = R;
  const v = scene.variant;
  const bd = rect(R, "board");
  const fill = v === 0 ? INK_DARK : v === 1 ? (p.s.id === "akhbaar" ? "#F7F2E6" : p.s.id === "cinema" ? "#FFF6E4" : p.panel) : p.panel;
  if (bd) {
    const [x, y, w, h] = bd;
    ctx.save();
    ctx.fillStyle = "#000"; ctx.globalAlpha = 0.35; rr(ctx, x + 12, y + 12, w, h, v === 2 ? 30 : 12); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = fill; rr(ctx, x, y, w, h, v === 2 ? 30 : 12); ctx.fill();
    ctx.strokeStyle = v === 2 ? p.a[0] : v === 0 ? "#F2B705" : p.ink; ctx.lineWidth = v === 2 ? 8 : 5; rr(ctx, x, y, w, h, v === 2 ? 30 : 12); ctx.stroke();
    if (v === 0) {
      // bulbs around the edge of the board, lit one after another; they sit on the frame, never on the words
      const per = 2 * (w + h), n = Math.floor(per / 70);
      for (let k = 0; k < n; k++) {
        let d = (k / n) * per, bx: number, by: number;
        if (d < w) { bx = x + d; by = y; } else if ((d -= w) < h) { bx = x + w; by = y + d; }
        else if ((d -= h) < w) { bx = x + w - d; by = y + h; } else { d -= w; bx = x; by = y + h - d; }
        ctx.fillStyle = t > 150 + k * 18 ? "#F2B705" : "#4a4336"; ctx.beginPath(); ctx.arc(bx, by, 10, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
  const q = (d: number) => easeOut(prog(t, d, 420));
  const lg = rect(R, "logo");
  if (lg && R.assets.logo && R.brief.logo) {
    const [x, y, w, h] = lg;
    ctx.save(); ctx.globalAlpha = q(0);
    ctx.fillStyle = "#FFFDF7"; rr(ctx, x, y, w, h, 14); ctx.fill();
    const lw = R.brief.logo.w, lh = R.brief.logo.h, k = (w * 0.84) / Math.max(lw, lh);
    ctx.drawImage(R.assets.logo, x + (w - lw * k) / 2, y + (h - lh * k) / 2, lw * k, lh * k);
    ctx.restore();
  }
  const accent = [p.a[0], p.a[1], p.a[2], "#F2B705"].find((c) => contrast(c, fill) >= 4.5);
  drawBlock(R, "name", { bg: fill, alpha: q(100) });
  drawBlock(R, "cta", { bg: fill, color: accent || p.ink, alpha: q(300), dy: (1 - q(300)) * 24 });
  drawBlock(R, "phone", { bg: fill, alpha: q(500) });
  drawBlock(R, "address", { bg: fill, alpha: q(600) });
  const qr = R.lock.qr, qb = rect(R, "qr");
  if (qr && qb) {
    const [x, y, size] = qb;
    ctx.save();
    ctx.globalAlpha = q(750);
    const quiet = Math.max(10, size * 0.06);
    ctx.fillStyle = "#ffffff"; rr(ctx, x, y, size, size, 10); ctx.fill();
    ctx.fillStyle = "#000000";
    const inner = size - 2 * quiet, c = inner / qr.n;
    for (let r2 = 0; r2 < qr.n; r2++) for (let c2 = 0; c2 < qr.n; c2++) if (qr.bits[r2 * qr.n + c2] === "1") ctx.fillRect(x + quiet + c2 * c, y + quiet + r2 * c, Math.ceil(c), Math.ceil(c));
    ctx.restore();
  }
}

/**
 * A product photo in a painted frame. It drops in and settles, the picture moves slowly inside the frame (pan, zoom
 * or tilt), and when the brief has an offer a yellow stamp with the new price lands inside the frame's corner.
 */
function photo(R: R) {
  const { ctx, p, t, dur, scene, brief } = R;
  const { photo: ph } = scenePhoto(scene, brief);
  const img = ph ? R.assets.photos?.[ph.hash] : null;
  const fb = rect(R, "frame");
  if (fb) {
    const [fx, fy, fw, fh] = fb;
    const drop = easeOut(prog(t, 0, 600));
    const dir = R.rng() < 0.5 ? -1 : 1;
    ctx.save();
    // the frame settles into its own place as it fades in; it never passes over the caption
    ctx.translate(0, (1 - drop) * -30);
    ctx.globalAlpha *= drop;
    const m = Math.max(20, Math.min(fw, fh) * 0.05);
    ctx.fillStyle = INK_DARK; ctx.fillRect(fx + 14, fy + 14, fw, fh);
    ctx.fillStyle = p.a[0]; ctx.fillRect(fx, fy, fw, fh);
    ctx.strokeStyle = p.a[2] === p.a[0] ? p.ink : p.a[2]; ctx.lineWidth = 5;
    ctx.strokeRect(fx + m * 0.45, fy + m * 0.45, fw - m * 0.9, fh - m * 0.9);
    const ix = fx + m, iy = fy + m, iw = fw - 2 * m, ih = fh - 2 * m;
    ctx.fillStyle = p.panel; ctx.fillRect(ix, iy, iw, ih);
    ctx.save(); ctx.beginPath(); ctx.rect(ix, iy, iw, ih); ctx.clip();
    if (img && ph) {
      const k = clamp(t / Math.max(1, dur));
      const cover = Math.max(iw / ph.w, ih / ph.h);
      let zoom = 1.12, ox = 0, oy = 0, rot = 0;
      if (scene.variant === 0) { ox = lerp(-0.9, 0.9, easeInOut(k)) * dir; oy = -0.15; }
      else if (scene.variant === 1) { zoom = lerp(1.04, 1.24, easeInOut(k)); ox = 0.25 * dir; oy = -0.2; }
      else { zoom = lerp(1.2, 1.08, k); oy = lerp(-0.7, 0.7, easeInOut(k)); rot = lerp(-0.03, 0.02, k) * dir; }
      const dw = ph.w * cover * zoom, dh = ph.h * cover * zoom;
      ctx.translate(ix + iw / 2 + (ox * (dw - iw)) / 2, iy + ih / 2 + (oy * (dh - ih)) / 2); ctx.rotate(rot);
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    } else {
      // the photo is still on its way (or was removed): a tied parcel, so the frame is never an empty hole
      const bw = iw * 0.5, bh = ih * 0.36, bx = ix + iw / 2 - bw / 2, by = iy + ih / 2 - bh / 2;
      ctx.fillStyle = INK_DARK; ctx.fillRect(bx + 10, by + 10, bw, bh);
      ctx.fillStyle = "#c9a26b"; ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = "#a67c45"; ctx.fillRect(bx, by, bw, bh * 0.22);
      ctx.strokeStyle = INK_DARK; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(bx + bw / 2, by); ctx.lineTo(bx + bw / 2, by + bh); ctx.moveTo(bx, by + bh * 0.6); ctx.lineTo(bx + bw, by + bh * 0.6); ctx.stroke();
    }
    ctx.restore();
    const o = brief.offer;
    if (o?.newPrice != null && o.oldPrice != null && o.newPrice < o.oldPrice) {
      const sq = easeOut(prog(t, 650, 380));
      if (sq > 0) {
        const r = Math.min(iw, ih) * 0.2;
        const sx = ix + iw - r - 12, sy = iy + ih - r - 12;
        const star = (dx: number) => {
          ctx.beginPath();
          for (let k = 0; k < 24; k++) { const ang = (k / 24) * Math.PI * 2, rr2 = k % 2 ? r * 0.86 : r; ctx.lineTo(dx + Math.cos(ang) * rr2, dx + Math.sin(ang) * rr2); }
          ctx.closePath(); ctx.fill();
        };
        ctx.save(); ctx.translate(sx, sy); ctx.scale(sq, sq);
        ctx.fillStyle = INK_DARK; star(8);
        ctx.fillStyle = "#F2B705"; star(0);
        ctx.fillStyle = INK_DARK; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const newS = "₹" + o.newPrice.toLocaleString("en-IN", { maximumFractionDigits: 2 });
        let px = r * 0.5;
        ctx.font = `400 ${px}px 'Rozha One',${FALLBACK},serif`;
        const w = ctx.measureText(newS).width;
        if (w > r * 1.4) { px *= (r * 1.4) / w; ctx.font = `400 ${px}px 'Rozha One',${FALLBACK},serif`; }
        ctx.fillText(newS, 0, r * 0.16);
        const oldS = "₹" + o.oldPrice.toLocaleString("en-IN", { maximumFractionDigits: 2 });
        let opx = r * 0.26;
        ctx.font = `700 ${opx}px ${FALLBACK},sans-serif`;
        const ow0 = ctx.measureText(oldS).width;
        if (ow0 > r * 1.1) { opx *= (r * 1.1) / ow0; ctx.font = `700 ${opx}px ${FALLBACK},sans-serif`; }
        ctx.fillText(oldS, 0, -r * 0.36);
        const ow = ctx.measureText(oldS).width;
        ctx.strokeStyle = "#B3140C"; ctx.lineWidth = Math.max(3, r * 0.05); ctx.beginPath(); ctx.moveTo(-ow * 0.58, -r * 0.3); ctx.lineTo(ow * 0.58, -r * 0.44); ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }
  const cq = easeOut(prog(t, 450, 450));
  drawBlock(R, "cap", { alpha: cq, dy: (1 - cq) * 30 });
}

export const SCENES: Record<Scene["type"], (R: R) => void> = {
  shutter, meter, kite: points, magazine: points, phone, ladoo, seal, price, countdown, end: endCard, photo,
};

export { dims, safeArea };
