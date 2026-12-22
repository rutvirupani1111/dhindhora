import type { Aspect, Box, Brief, Doc, LayoutLock, Scene, StyleId, TextBlock } from "./core";
import { LAYOUT_EPOCH, RENDERER_VERSION, canonicalJSON, fnv1a, formatNumber, formatPrice, hasDeva, hasIndic, labelsFor, normalizePhone, regionalScript } from "./core";
import { FALLBACK, STYLES, scriptFont } from "./styles";

export function dims(a: Aspect): [number, number] {
  return a === "9:16" ? [1080, 1920] : a === "1:1" ? [1080, 1080] : [1920, 1080];
}
export type Rect = { x: number; y: number; w: number; h: number };
/** 9:16 keeps text out of the top 12% and bottom 18% (Reels/Shorts overlays); others use a 6% inset. */
export function safeArea(a: Aspect): Rect {
  const [W, H] = dims(a);
  if (a === "9:16") return { x: W * 0.07, y: H * 0.12, w: W * 0.86, h: H * 0.7 };
  return { x: W * 0.06, y: H * 0.06, w: W * 0.88, h: H * 0.88 };
}

export function pointById(b: Brief, ref: string) {
  const id = ref.split(".")[1];
  return b.points.find((p) => p.id === id)?.text ?? "";
}
export function numberById(b: Brief, ref: string) {
  const id = ref.split(".")[1];
  return b.numbers.find((n) => n.id === id);
}
/** The photo a photo scene shows, and its place among the brief's photos. */
export function scenePhoto(scene: Scene, b: Brief) {
  const ph = b.photos || [];
  const i = ph.findIndex((p) => "photos." + p.hash.slice(0, 12) === scene.source[0]);
  return { photo: i >= 0 ? ph[i] : undefined, index: Math.max(0, i) };
}
export function sceneNumbers(scene: Scene, b: Brief) {
  return scene.source.filter((s) => s.startsWith("numbers.")).map((s) => numberById(b, s)).filter(Boolean) as Brief["numbers"];
}
export function scenePoints(scene: Scene, b: Brief) {
  return scene.source.filter((s) => s.startsWith("points.")).map((s) => pointById(b, s)).filter((t) => t.trim());
}

/** Text for a key: the hand override if set, else read live from the brief. */
export function textFor(scene: Scene, b: Brief, key: string): string {
  if (scene.text[key] !== undefined) return scene.text[key];
  const L = labelsFor(b);
  const pts = scenePoints(scene, b);
  const nums = sceneNumbers(scene, b);
  switch (scene.type) {
    case "shutter": {
      const first = scene.source[0] || "name";
      if (key === "head") return first === "name" ? b.name : first === "oneLiner" ? b.oneLiner : pointById(b, first) || b.name;
      if (key === "sub") return first === "name" ? b.oneLiner : b.name;
      return "";
    }
    case "kite": case "magazine": {
      const i = Number(key.slice(1)); return pts[i] ?? "";
    }
    case "meter": case "ladoo": {
      const i = Number(key.slice(3)); return nums[i]?.label ?? "";
    }
    case "phone":
      return key === "title" ? b.name : key === "line" ? b.oneLiner : "";
    case "seal": return key === "name" ? b.name : "";
    case "price": return key === "tag" ? L.priceTag : key === "head" ? b.name : "";
    case "countdown": return key === "head" ? L.countdown : key === "label" ? L.daysLeft : "";
    case "end":
      return key === "cta" ? b.cta.text : key === "name" ? b.name : key === "phone" ? b.cta.phone || "" : key === "address" ? b.cta.address || "" : "";
    case "photo": {
      // each photo is captioned with the good thing of the same place in the list, else the shop's name
      if (key !== "cap") return "";
      const filled = b.points.filter((p) => p.text.trim());
      return filled[scenePhoto(scene, b).index]?.text || b.name;
    }
  }
  return "";
}

export type Kind = "display" | "body" | "num";
export type BlockSpec = { key: string; kind: Kind };
/** The words a scene draws that the owner can change, in drawing order. */
export function blockSpecs(scene: Scene, b: Brief, _aspect?: Aspect): BlockSpec[] {
  void _aspect;
  const many = (pre: string, n: number, kind: Kind) => Array.from({ length: Math.max(1, n) }, (_, i) => ({ key: pre + i, kind }));
  switch (scene.type) {
    case "shutter": return [{ key: "head", kind: (scene.source[0] || "name") === "name" ? "display" : "body" }, { key: "sub", kind: "body" }];
    case "kite": case "magazine": return many("p", scenePoints(scene, b).length, "body");
    case "meter": case "ladoo": return many("lab", sceneNumbers(scene, b).length, "body");
    case "phone": return [{ key: "title", kind: "display" }, { key: "line", kind: "body" }];
    case "seal": return [{ key: "name", kind: "display" }];
    case "price": return [{ key: "head", kind: "display" }, { key: "tag", kind: "body" }];
    case "countdown": return [{ key: "head", kind: "body" }, { key: "label", kind: "body" }];
    case "end": return [{ key: "name", kind: "display" }, { key: "cta", kind: "body" }, { key: "phone", kind: "body" }, { key: "address", kind: "body" }];
    case "photo": return [{ key: "cap", kind: "body" }];
  }
}

export type Measure = (font: string, text: string) => { w: number; asc: number; desc: number };
let mctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
export const defaultMeasure: Measure = (font, text) => {
  if (!mctx) {
    mctx = typeof OffscreenCanvas !== "undefined"
      ? (new OffscreenCanvas(8, 8).getContext("2d") as OffscreenCanvasRenderingContext2D)
      : (document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D);
  }
  mctx!.font = font;
  const m = mctx!.measureText(text);
  return { w: m.width, asc: m.actualBoundingBoxAscent || 0, desc: m.actualBoundingBoxDescent || 0 };
};

export function fontString(px: number, family: string, weight: number) {
  return `${weight} ${Math.round(px)}px '${family}',${FALLBACK},sans-serif`;
}
/**
 * The family a line is drawn in. Display faces are for the shop's name; everything people must read quickly (offers,
 * calls to action, labels) is in the style's body face. A long name in an all-caps display face reads as a wall of
 * capitals, so it falls back to the body face too.
 */
export function blockFont(styleId: StyleId, kind: Kind, text: string): { family: string; weight: number; display: boolean } {
  const f = STYLES[styleId].fonts;
  if (kind === "num") return { family: "Rozha One", weight: 400, display: true };
  // a line in Gujarati, Tamil and the rest takes that script's sibling of the style's family
  const sc = regionalScript(text);
  const own = sc && scriptFont(styleId, kind === "display" ? "display" : "body", sc);
  if (own) return { ...own, display: false };
  if (kind === "display") {
    if (hasDeva(text)) return { family: f.deva, weight: f.devaWeight, display: true };
    if (styleId === "kirana" && text.length > 18) return { family: f.body, weight: 700, display: false };
    return { family: f.display, weight: f.displayWeight, display: true };
  }
  return { family: f.body, weight: 700, display: false };
}

export const LINE_H = 1.18;
/** Devanagari's matras and the southern scripts' tall stacks need more room between lines than Latin. */
export const padFor = (text: string) => (hasDeva(text) ? 1.12 : hasIndic(text) ? 1.16 : 1);
export function graphemes(text: string): string[] {
  const Sg = (Intl as any).Segmenter;
  if (Sg) return Array.from(new Sg(undefined, { granularity: "grapheme" }).segment(text) as Iterable<any>).map((x: any) => x.segment);
  return Array.from(text);
}
/** The space drawn between two words. Display faces get at least 0.3 em, so no two words ever run together. */
export function wordGap(font: string, px: number, display: boolean, measure: Measure) {
  const sp = measure(font, " ").w || px * 0.25;
  return display ? Math.max(sp, px * 0.3) : sp;
}
export function lineWidth(line: string, font: string, gap: number, measure: Measure) {
  const words = line.split(" ").filter(Boolean);
  return words.reduce((a, w) => a + measure(font, w).w, 0) + gap * Math.max(0, words.length - 1);
}

/**
 * Greedy wrap on spaces. Returns split = true when some word is wider than the line: without allowBreak the wrap is
 * refused (the caller tries a smaller size); with it, the word breaks into hyphenated pieces.
 */
export function wrapWords(text: string, font: string, maxW: number, gap: number, measure: Measure, allowBreak: boolean): { lines: string[]; split: boolean } {
  const lines: string[] = [];
  let split = false;
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    let cur: string[] = [], curW = 0;
    const flush = () => { if (cur.length) lines.push(cur.join(" ")); cur = []; curW = 0; };
    for (const w0 of words) {
      let w = w0, ww = measure(font, w).w;
      if (ww > maxW) {
        split = true;
        if (!allowBreak) return { lines: [], split };
        flush();
        const parts: string[][] = [[]];
        for (const g of graphemes(w)) {
          const cur = parts[parts.length - 1];
          if (cur.length && measure(font, cur.join("") + g + "-").w > maxW) parts.push([g]); else cur.push(g);
        }
        // never leave one or two letters alone on the last line
        const last = parts[parts.length - 1], prev = parts[parts.length - 2];
        while (prev && last.length < 3 && prev.length > 3) last.unshift(prev.pop()!);
        parts.slice(0, -1).forEach((x) => lines.push(x.join("") + "-"));
        w = last.join(""); ww = measure(font, w).w;
      }
      const add = cur.length ? curW + gap + ww : ww;
      if (cur.length && add > maxW) { flush(); cur = [w]; curW = ww; }
      else { cur.push(w); curW = add; }
    }
    flush();
  }
  return { lines, split };
}
/** Kept for callers that want plain lines at one size. */
export function wrap(text: string, font: string, maxW: number, measure: Measure): string[] {
  return wrapWords(text, font, maxW, measure(font, " ").w, measure, true).lines;
}

function ellipsize(line: string, font: string, gap: number, maxW: number, measure: Measure) {
  const words = line.replace(/-$/, "").split(" ");
  while (words.length > 1 && lineWidth(words.join(" ") + "…", font, gap, measure) > maxW) words.pop();
  let s = words.join(" ");
  if (lineWidth(s + "…", font, gap, measure) > maxW) {
    const g = graphemes(s);
    while (g.length > 1 && measure(font, g.join("") + "…").w > maxW) g.pop();
    s = g.join("");
  }
  return s + "…";
}

export type Fitted = { lines: string[]; px: number; family: string; weight: number; gap: number; h: number; w: number; overflow: boolean };
/**
 * The largest size from px0 down to floor at which the words wrap into maxW without splitting any word and within
 * maxLines. Only at the floor may an over-long word break, with a hyphen; if the words still need more lines than
 * allowed, the last line ends in "…" and overflow is set, so the form can say so. Never returns lines wider than maxW.
 */
export function fitText(text: string, kind: Kind, styleId: StyleId, maxW: number, px0: number, floor: number, maxLines: number, measure: Measure): Fitted {
  const { family, weight, display } = blockFont(styleId, kind, text);
  const pad = padFor(text);
  floor = Math.max(8, Math.floor(Math.min(floor, px0)));
  const done = (lines: string[], px: number, gap: number, overflow: boolean): Fitted => {
    const font = fontString(px, family, weight);
    return { lines, px, family, weight, gap, overflow, h: Math.max(1, lines.length) * px * LINE_H * pad, w: Math.max(0, ...lines.map((l) => lineWidth(l, font, gap, measure))) };
  };
  for (let px = Math.floor(px0); ; px = Math.max(floor, px - (px > 90 ? 4 : 2))) {
    const font = fontString(px, family, weight);
    const gap = wordGap(font, px, display, measure);
    const r = wrapWords(text, font, maxW, gap, measure, false);
    if (!r.split && r.lines.length <= maxLines) return done(r.lines, px, gap, false);
    if (px === floor) break;
  }
  const font = fontString(floor, family, weight);
  const gap = wordGap(font, floor, display, measure);
  let lines = wrapWords(text, font, maxW, gap, measure, true).lines;
  let overflow = false;
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] = ellipsize(lines[maxLines - 1], font, gap, maxW, measure);
    overflow = true;
  }
  return done(lines, floor, gap, overflow);
}

// ---------- a small layout engine: text and shapes stacked from measured heights ----------
type Out = { blocks: Record<string, TextBlock>; rects: Record<string, Box> };
type C = { s: number; cap: number; st: StyleId; measure: Measure; fb: number; fd: number };
type Part = { h: number; w: number; place: (x: number, y: number, w: number, out: Out, h?: number) => void };
type Node = (c: C, w: number) => Part;

/** Lines that sit side by side (the cards of one scene): all of them are drawn at the size the longest one needs. */
type Group = { all: string[]; cache: Map<string, number> };
const group = (all: string[]): Group => ({ all, cache: new Map() });
function text(key: string, t: string, kind: Kind, px: number, o: { maxLines?: number; floor?: number; align?: "left" | "center"; w?: number; group?: Group } = {}): Node | null {
  if (!t || !t.trim()) return null;
  return (c, w) => {
    const bw = o.w ? Math.min(w, o.w) : w;
    const floor = o.floor ?? (kind === "body" ? c.fb : c.fd);
    const lines = Math.max(1, Math.min(o.maxLines ?? 4, c.cap));
    let px0 = Math.max(floor, px * c.s);
    if (o.group) {
      // every card in a set has the same width, so the size one card's words need is the size for all of them
      const k = `${c.s}|${lines}|${bw}`;
      let gp = o.group.cache.get(k);
      if (gp === undefined) {
        gp = Math.min(px0, ...o.group.all.filter((s) => s && s.trim()).map((s) => fitText(s, kind, c.st, bw, px0, floor, lines, c.measure).px));
        o.group.cache.set(k, gp);
      }
      px0 = gp;
    }
    const f = fitText(t, kind, c.st, bw, px0, floor, lines, c.measure);
    return {
      h: f.h, w: f.w,
      place: (x, y, W, out, H) => {
        const ww = Math.min(bw, W), bx = x + (W - ww) / 2, hh = H ?? f.h;
        out.blocks[key] = { lines: f.lines, px: f.px, family: f.family, weight: f.weight, gap: Math.round(f.gap * 100) / 100, box: [bx, y + (hh - f.h) / 2, ww, f.h], align: o.align || "center", ...(f.overflow ? { overflow: true } : {}) };
      },
    };
  };
}
function space(key: string, h: number, o: { w?: number; minH?: number; square?: boolean } = {}): Node {
  return (c, w) => {
    // shapes never grow past their designed size; only words (and the room around them) scale up for short text
    const hh = Math.max(o.minH ?? 0, h * Math.min(1, c.s));
    const bw = o.square ? hh : Math.min(w, o.w ?? w);
    return { h: hh, w: bw, place: (x, y, W, out, H) => { out.rects[key] = [x + (W - bw) / 2, y + ((H ?? hh) - hh) / 2, bw, hh]; } };
  };
}
const kept = (ns: (Node | null)[]) => ns.filter(Boolean) as Node[];
function column(ns: (Node | null)[], gap: number): Node {
  const nodes = kept(ns);
  return (c, w) => {
    const parts = nodes.map((n) => n(c, w));
    const g = gap * c.s;
    const h = parts.reduce((a, p) => a + p.h, 0) + g * Math.max(0, parts.length - 1);
    return {
      h, w: Math.max(0, ...parts.map((p) => p.w)),
      place: (x, y, W, out, H) => {
        let yy = y + ((H ?? h) - h) / 2;
        for (const p of parts) { p.place(x, yy, W, out); yy += p.h + g; }
      },
    };
  };
}
/** A filled shape (card, tag, pill) with its content inside a padding. fit shrinks it to the content's width. */
function box(key: string, pad: number, inner: Node, o: { w?: number; fit?: boolean; padX?: number } = {}): Node {
  return (c, w) => {
    const bw0 = Math.min(w, o.w ?? w);
    const p = Math.max(10, pad * c.s), px = Math.max(10, (o.padX ?? pad) * c.s);
    const part = inner(c, bw0 - 2 * px);
    const bw = o.fit ? Math.min(bw0, part.w + 2 * px) : bw0;
    const h = part.h + 2 * p;
    return {
      h, w: bw,
      place: (x, y, W, out, H) => {
        const hh = H ?? h, bx = x + (W - bw) / 2;
        out.rects[key] = [bx, y, bw, hh];
        part.place(bx + px, y + p, bw - 2 * px, out, hh - 2 * p);
      },
    };
  };
}
/** Cells in a grid, all the same size: the tallest cell sets every row's height. */
function grid(ns: Node[], cols: number, gap: number): Node {
  return (c, w) => {
    const g = gap * Math.min(1.2, c.s);
    const cw = (w - g * (cols - 1)) / cols;
    const parts = ns.map((n) => n(c, cw));
    const ch = Math.max(0, ...parts.map((p) => p.h));
    const rows = Math.ceil(ns.length / cols);
    const h = rows * ch + (rows - 1) * g;
    return {
      h, w,
      place: (x, y, W, out, H) => {
        const y0 = y + ((H ?? h) - h) / 2;
        parts.forEach((p, i) => {
          const r = Math.floor(i / cols), k = i % cols;
          const inRow = Math.min(cols, ns.length - r * cols);
          const x0 = x + (W - (inRow * cw + (inRow - 1) * g)) / 2;
          p.place(x0 + k * (cw + g), y0 + r * (ch + g), cw, out, ch);
        });
      },
    };
  };
}
/** An icon beside a text, for list cards. */
function iconRow(iconKey: string, d: number, t: Node, gap: number): Node {
  return (c, w) => {
    const dd = Math.max(44, d * c.s), g = gap * c.s;
    const part = t(c, w - dd - g);
    const h = Math.max(dd, part.h);
    return {
      h, w,
      place: (x, y, W, out, H) => {
        const hh = H ?? h;
        out.rects[iconKey] = [x, y + (hh - dd) / 2, dd, dd];
        part.place(x + dd + g, y, W - dd - g, out, hh);
      },
    };
  };
}
/** Two columns side by side: left takes frac of the width. */
function split(left: Node, right: Node, frac: number, gap: number): Node {
  return (c, w) => {
    const g = gap * c.s, lw = (w - g) * frac, rw = w - g - lw;
    const a = left(c, lw), b = right(c, rw);
    const h = Math.max(a.h, b.h);
    return { h, w, place: (x, y, _W, out, H) => { const hh = H ?? h; a.place(x, y, lw, out, hh); b.place(x + lw + g, y, rw, out, hh); } };
  };
}
/**
 * Fits a node tree into a region: the largest scale (1 down to 0.4) at which it is no taller than the region, then
 * the lines allowed per block step down until it fits. The result is centred in the region.
 */
function solve(node: Node, R: Rect, base: Omit<C, "s" | "cap">): Out {
  let best: Part | null = null;
  // short words grow (up to 1.5x) until they fill most of the frame, so a two-word title is big, not lost in the middle
  for (let s = 1.5; s > 1; s -= 0.05) {
    const p = node({ ...base, s, cap: 99 }, R.w);
    if (p.h <= R.h * 0.8) { best = p; break; }
  }
  for (let s = 1; !best && s >= 0.4 - 1e-9; s -= 0.04) {
    const p = node({ ...base, s, cap: 99 }, R.w);
    if (p.h <= R.h) { best = p; break; }
  }
  for (let cap = 5; !best && cap >= 1; cap--) {
    const p = node({ ...base, s: 0.4, cap }, R.w);
    if (p.h <= R.h || cap === 1) best = p;
  }
  const out: Out = { blocks: {}, rects: {} };
  best!.place(R.x, R.y + Math.max(0, (R.h - best!.h) / 2), R.w, out);
  return out;
}

const inset = (r: Rect, fx: number, fy = fx): Rect => ({ x: r.x + r.w * fx, y: r.y + r.h * fy, w: r.w * (1 - 2 * fx), h: r.h * (1 - 2 * fy) });

/** The price as the scene shows it, and the honest discount: rounded down, and none under 5%. */
export function offerFigures(b: Brief) {
  const o = b.offer || {};
  const ok = o.oldPrice != null && o.newPrice != null && o.newPrice < o.oldPrice;
  const pct = ok ? Math.floor((1 - o.newPrice! / o.oldPrice!) * 100 + 1e-9) : 0;
  return {
    oldS: o.oldPrice != null ? formatPrice(o.oldPrice) : "",
    newS: o.newPrice != null ? formatPrice(o.newPrice) : "",
    pct: ok && pct >= 5 && (pct < 100 || o.newPrice === 0) ? pct : 0,
  };
}

/** The node tree for each scene: where every word and shape goes, sized from the words themselves. */
function plan(scene: Scene, doc: Pick<Doc, "brief" | "aspect" | "style">, st: StyleId, measure: Measure): { node: Node; region: Rect; post?: (o: Out) => void } {
  const b = doc.brief, A = doc.aspect, S = safeArea(A);
  const tall = A === "9:16", wide = A === "16:9";
  const T = (k: string) => textFor(scene, b, k);
  const pick = (t: number, q: number, w: number) => (tall ? t : wide ? w : q);
  switch (scene.type) {
    case "shutter": {
      const nameHead = (scene.source[0] || "name") === "name";
      return {
        region: wide ? inset(S, 0.05, 0) : S,
        node: column([
          text("head", T("head"), nameHead ? "display" : "body", nameHead ? pick(168, 150, 156) : pick(132, 116, 120), { maxLines: 4 }),
          T("sub") ? space("rule", 12, { w: 160, minH: 8 }) : null,
          text("sub", T("sub"), "body", pick(66, 58, 60), { maxLines: 4 }),
        ], 44),
      };
    }
    case "kite": case "magazine": {
      const n = Math.max(1, scenePoints(scene, b).length);
      const cols = wide ? (n <= 3 ? n : n === 4 ? 2 : 3) : A === "1:1" ? (n <= 3 ? 1 : 2) : 1;
      const list = cols === 1;
      const px = n === 1 ? pick(84, 76, 80) : n <= 3 ? pick(62, 54, 56) : pick(50, 42, 46);
      const icon = n === 1 ? 120 : list ? 86 : 76;
      const g = group(Array.from({ length: n }, (_, i) => T("p" + i)));
      const cards = Array.from({ length: n }, (_, i) => {
        const t = text("p" + i, T("p" + i), "body", px, { maxLines: 4, align: list ? "left" : "center", group: g }) || space("e" + i, 1);
        return box("card" + i, 34, list ? iconRow("icon" + i, icon, t, 30) : column([space("icon" + i, icon, { square: true, minH: 44 }), t], 22), { padX: 38 });
      });
      return { region: S, node: grid(cards, cols, wide ? 40 : 34) };
    }
    case "meter": {
      const nums = sceneNumbers(scene, b);
      const n = Math.max(1, nums.length);
      const cols = n === 1 ? 1 : n === 2 ? (wide ? 2 : 1) : n === 3 ? (wide ? 3 : 1) : 2;
      const vpx = n === 1 ? pick(230, 200, 220) : n === 2 ? pick(170, 120, 170) : n === 3 ? pick(130, 92, 130) : pick(120, 104, 120);
      const lpx = n === 1 ? pick(64, 56, 60) : n === 2 ? pick(54, 46, 52) : pick(46, 40, 44);
      const list = nums.length ? nums : [null];
      const gv = group(list.map((num) => (num ? formatNumber(num, num.value, b.lang) : "0")));
      const gl = group(list.map((_, i) => T("lab" + i)));
      const cells = list.map((num, i) => box("cell" + i, n >= 3 ? 26 : 38, column([
        text("_v" + i, gv.all[i], "num", vpx, { maxLines: 1, group: gv }),
        text("lab" + i, T("lab" + i), "body", lpx, { maxLines: 3, group: gl }),
      ], 10)));
      const one = n === 1 ? (wide ? S.w * 0.62 : S.w * 0.9) : undefined;
      return { region: S, node: one ? box("wrap", 0, grid(cells, 1, 0), { w: one }) : grid(cells, cols, 36) };
    }
    case "ladoo": return { region: S, node: column([], 0), post: (o) => chartLayout(scene, doc, st, measure, o) };
    case "phone": {
      const ph = pick(S.h * 0.5, S.h * 0.9, S.h * 0.9);
      const phone = space("phone", ph, { w: ph * 0.5, minH: ph * 0.6 });
      const title = text("title", T("title"), "display", pick(104, 88, 96), { maxLines: tall ? 2 : 4 });
      const line = text("line", T("line"), "body", pick(54, 46, 52), { maxLines: tall ? 3 : 6 });
      return {
        region: S,
        node: !tall ? split(column([title, line], 30), phone, wide ? 0.55 : 0.5, 40) : column([title, phone, line], 36),
        post: (o) => {
          const r = o.rects.phone; if (!r) return;
          const [x, y, w, h] = r, m = w * 0.06, sw = w - 2 * m;
          const top = y + m + h * 0.05;
          // the shop's name and call to action inside the drawn phone are part of the picture: they may get small, never cut
          const nameF = fitText(b.name || " ", "body", st, sw - 40, 40, 18, 4, measure);
          o.blocks._pn = { lines: nameF.lines, px: nameF.px, family: nameF.family, weight: nameF.weight, gap: nameF.gap, ...(nameF.overflow ? { overflow: true } : {}), box: [x + m + 20, top + 12, sw - 40, nameF.h], align: "left" };
          o.rects.phead = [x + m, top, sw, nameF.h + 24];
          const ctaF = fitText(b.cta.text || " ", "body", st, sw - 70, 36, 18, 4, measure);
          const cy = y + h - m - h * 0.06 - (ctaF.h + 30);
          o.rects.pcta = [x + m + 18, cy, sw - 36, ctaF.h + 30];
          o.blocks._pc = { lines: ctaF.lines, px: ctaF.px, family: ctaF.family, weight: ctaF.weight, gap: ctaF.gap, ...(ctaF.overflow ? { overflow: true } : {}), box: [x + m + 35, cy + 15, sw - 70, ctaF.h], align: "center" };
        },
      };
    }
    case "seal": {
      const d = Math.min(S.w * 0.56, S.h * 0.42);
      return { region: S, node: column([space("seal", d, { square: true, minH: d * 0.5 }), text("name", T("name"), "display", pick(110, 96, 100), { maxLines: 3 })], 48) };
    }
    case "price": {
      const f = offerFigures(b);
      const tagW = pick(S.w * 0.8, S.w * 0.72, S.w * 0.46);
      return {
        region: S,
        node: column([
          text("head", T("head"), "display", pick(92, 78, 84), { maxLines: 2 }),
          text("_old", f.oldS, "num", pick(170, 132, 150), { maxLines: 1, w: S.w * 0.8 }),
          // "Only" and the saving are read at a glance on a phone, so neither is ever smaller than about 6% of the frame's width
          f.newS ? box("tag", 34, column([text("tag", T("tag"), "body", pick(70, 64, 66), { maxLines: 2, floor: pick(62, 56, 58) }), text("_new", f.newS, "num", pick(184, 150, 160), { maxLines: 1 })], 6), { w: tagW, padX: 44 }) : null,
          f.pct ? box("badge", 16, text("_pct", `${f.pct}% ${labelsFor(b).off}`, "body", pick(70, 64, 66), { maxLines: 1, floor: pick(56, 52, 54) })!, { fit: true, w: tagW, padX: 36 }) : null,
        ], 34),
      };
    }
    case "countdown": {
      const L = labelsFor(b);
      const area = pick(S.h * 0.27, S.h * 0.32, S.h * 0.38);
      return {
        region: S,
        node: column([
          text("head", T("head"), "body", pick(78, 66, 70), { maxLines: 2 }),
          space("digits", area, { minH: area * 0.55 }),
          text("label", T("label"), "body", pick(74, 62, 66), { maxLines: 2 }),
        ], 40),
        post: (o) => {
          // the last day, the day before and an ended offer read as one big line in place of the number
          const ys = Object.values(o.blocks).map((x) => x.box).concat(o.rects.digits ? [o.rects.digits] : []);
          const y0 = Math.min(...ys.map((x) => x[1])), y1 = Math.max(...ys.map((x) => x[1] + x[3]));
          for (const [k, t] of [["_today", L.lastDay], ["_tomorrow", L.tomorrow], ["_ended", L.ended]] as const) {
            const F = fitText(t, "body", st, S.w * 0.9, pick(150, 128, 140), 40, 3, measure);
            o.blocks[k] = { lines: F.lines, px: F.px, family: F.family, weight: F.weight, gap: F.gap, ...(F.overflow ? { overflow: true } : {}), box: [S.x + S.w * 0.05, (y0 + y1) / 2 - F.h / 2, S.w * 0.9, F.h], align: "center" };
          }
        },
      };
    }
    case "end": {
      const pad = inset(S, wide ? 0.05 : 0.07, wide ? 0.08 : 0.05);
      const qr = !!qrPayload(b);
      const words = [
        b.logo ? space("logo", 120, { square: true, minH: 72 }) : null,
        text("name", T("name"), "display", pick(96, 80, 88), { maxLines: 2, align: wide && qr ? "left" : "center" }),
        text("cta", T("cta"), "body", pick(104, 84, 92), { maxLines: 3, align: wide && qr ? "left" : "center" }),
        text("phone", T("phone"), "body", pick(78, 60, 62), { maxLines: 1, floor: pick(52, 44, 46), align: wide && qr ? "left" : "center" }),
        text("address", T("address"), "body", pick(62, 50, 52), { maxLines: 4, floor: pick(44, 38, 40), align: wide && qr ? "left" : "center" }),
      ];
      const q = pick(Math.min(S.w * 0.36, S.h * 0.24), S.h * 0.28, S.h * 0.5);
      const qrNode = space("qr", q, { square: true, minH: 190 });
      return {
        region: pad,
        node: wide && qr ? split(column(words, 26), qrNode, 0.64, 60) : column([...words, qr ? qrNode : null], 30),
        post: (o) => { o.rects.board = [S.x - 16, S.y - 16, S.w + 32, S.h + 32]; },
      };
    }
    case "photo": {
      const cap = text("cap", T("cap"), "body", pick(76, 64, 70), { maxLines: 3 });
      const frame = space("frame", pick(S.h * 0.66, S.h * 0.66, S.h * 0.94), { w: pick(S.w * 0.94, S.w * 0.84, S.w * 0.56), minH: S.h * 0.4 });
      return { region: S, node: wide ? split(frame, column([cap], 0), 0.58, 50) : column([frame, cap], 40) };
    }
  }
}

/** The chart: bars sized exactly in proportion from zero, each value printed, each label wrapped in its own column. */
function chartLayout(scene: Scene, doc: Pick<Doc, "brief" | "aspect" | "style">, st: StyleId, measure: Measure, o: Out) {
  const b = doc.brief, S = safeArea(doc.aspect), tall = doc.aspect === "9:16", wide = doc.aspect === "16:9";
  const nums = sceneNumbers(scene, b).filter((n) => n.value >= 0);
  const n = Math.max(1, nums.length);
  const max = Math.max(1e-9, ...nums.map((x) => x.value));
  const fb = wide ? 40 : 34;
  if (scene.variant === 1) {
    // rows: the label on the left, the bar and its value to the right
    const lw = S.w * 0.36, gx = 28, vW = S.w * 0.22;
    const rowsH = (S.h - 40 * (n - 1)) / n;
    const labs = nums.map((x, i) => fitText(textFor(scene, b, "lab" + i) || " ", "body", st, lw, tall ? 50 : 44, fb, 3, measure));
    const vals = nums.map((x) => fitText(formatNumber(x, x.value, b.lang), "num", st, vW, tall ? 80 : 66, 30, 1, measure));
    const vpx = Math.min(...vals.map((v) => v.px));
    const rowH = Math.min(rowsH, Math.max(...labs.map((l) => l.h), vpx * 1.3) + 30);
    const y0 = S.y + (S.h - (n * rowH + (n - 1) * 40)) / 2;
    nums.forEach((x, i) => {
      const y = y0 + i * (rowH + 40);
      const l = labs[i];
      o.blocks["lab" + i] = { lines: l.lines, px: l.px, family: l.family, weight: l.weight, gap: l.gap, ...(l.overflow ? { overflow: true } : {}), box: [S.x, y + (rowH - l.h) / 2, lw, l.h], align: "left" };
      const barMax = S.w - lw - gx - vW - 20;
      const len = barMax * (x.value / max);
      const bt = Math.min(rowH * 0.62, 110);
      o.rects["bar" + i] = [S.x + lw + gx, y + (rowH - bt) / 2, len, bt];
      const v = fitText(formatNumber(x, x.value, b.lang), "num", st, vW, vpx, 30, 1, measure);
      o.blocks["_v" + i] = { lines: v.lines, px: v.px, family: v.family, weight: v.weight, gap: v.gap, ...(v.overflow ? { overflow: true } : {}), box: [S.x + lw + gx + len + 20, y + (rowH - v.h) / 2, vW, v.h], align: "left" };
    });
    return;
  }
  const colW = S.w / n;
  const labs = nums.map((_, i) => fitText(textFor(scene, b, "lab" + i) || " ", "body", st, colW * 0.9, tall ? 46 : 40, fb, 3, measure));
  const labH = Math.max(...labs.map((l) => l.h));
  const vals0 = nums.map((x) => fitText(formatNumber(x, x.value, b.lang), "num", st, colW * 0.92, tall ? 84 : 70, 30, 1, measure));
  const vpx = Math.min(...vals0.map((v) => v.px));
  const vals = nums.map((x) => fitText(formatNumber(x, x.value, b.lang), "num", st, colW * 0.92, vpx, 30, 1, measure));
  const valH = Math.max(...vals.map((v) => v.h));
  const baseY = S.y + S.h - labH - 30;
  o.rects.base = [S.x, baseY, S.w, 8];
  const top = S.y + valH + 18;
  const barsH = Math.max(40, baseY - top);
  nums.forEach((x, i) => {
    const cx = S.x + colW * (i + 0.5), bw = Math.min(colW * 0.56, 260);
    const h = barsH * (x.value / max);
    o.rects["bar" + i] = [cx - bw / 2, baseY - h, bw, h];
    const v = vals[i];
    o.blocks["_v" + i] = { lines: v.lines, px: v.px, family: v.family, weight: v.weight, gap: v.gap, ...(v.overflow ? { overflow: true } : {}), box: [cx - colW * 0.46, baseY - h - 18 - v.h, colW * 0.92, v.h], align: "center" };
    const l = labs[i];
    o.blocks["lab" + i] = { lines: l.lines, px: l.px, family: l.family, weight: l.weight, gap: l.gap, ...(l.overflow ? { overflow: true } : {}), box: [cx - colW * 0.45, baseY + 24, colW * 0.9, l.h], align: "center" };
  });
}

export function lockSig(scene: Scene, doc: Pick<Doc, "brief" | "aspect" | "style">) {
  const st = scene.style || doc.style;
  const b = doc.brief;
  const keys = blockSpecs(scene, b, doc.aspect).map((s) => textFor(scene, b, s.key));
  const nums = sceneNumbers(scene, b).map((n) => formatNumber(n, n.value, b.lang));
  const extra = scene.type === "price" || scene.type === "photo" ? offerFigures(b) : scene.type === "countdown" ? labelsFor(b) : scene.type === "end" ? [qrPayload(b), !!b.logo] : scene.type === "phone" ? [b.name, b.cta.text] : "";
  return String(fnv1a(canonicalJSON([LAYOUT_EPOCH, scene.type, scene.variant, st, doc.aspect, keys, nums, scene.source, extra, scene.type === "photo" ? scenePhoto(scene, b).photo?.hash || "" : ""])));
}

/** Kept for old callers: days from now to the end of an offer's last day. The countdown now counts from the viewer's date. */
export function daysLeft(endsOn: string | undefined, nowMs: number) {
  if (!endsOn) return 0;
  const end = Date.parse(endsOn + "T23:59:59");
  return Math.max(0, Math.ceil((end - nowMs) / 86400000));
}

/** The studio and the server inject a QR encoder; the matrix is frozen into the end card's lock so players need none. */
export type QrFn = (text: string) => { n: number; bits: string } | undefined;
let qrImpl: QrFn | undefined;
export function setQrEncoder(fn: QrFn) { qrImpl = fn; }
/** What the end card's QR opens: the shop's own link, else a WhatsApp chat with the same number the share page uses. */
export function qrPayload(b: Brief) {
  if (b.cta.url && /^https?:\/\//.test(b.cta.url)) return b.cta.url;
  const d = normalizePhone(b.cta.phone);
  if (d.length >= 8) return "https://wa.me/" + d;
  return "";
}

/** Freezes line breaks, font sizes and shapes into the scene. Runs in the studio at edit time and in the player. */
export function layoutScene(scene: Scene, doc: Pick<Doc, "brief" | "aspect" | "style">, measure: Measure = defaultMeasure, _nowMs?: number): LayoutLock {
  void _nowMs;
  const st = scene.style || doc.style;
  const [W] = dims(doc.aspect);
  const big = W > 1080;
  const P = plan(scene, doc, st, measure);
  const out = solve(P.node, P.region, { st, measure, fb: big ? 40 : 34, fd: big ? 50 : 42 });
  P.post?.(out);
  // a tenth of a pixel is plenty, and keeps a saved doc small
  const r1 = (v: number) => Math.round(v * 10) / 10;
  for (const k in out.blocks) { const bl = out.blocks[k]; bl.box = bl.box.map(r1) as Box; }
  for (const k in out.rects) out.rects[k] = out.rects[k].map(r1) as Box;
  const lock: LayoutLock = { rv: RENDERER_VERSION, ep: LAYOUT_EPOCH, aspect: doc.aspect, style: st, blocks: out.blocks, rects: out.rects, sig: lockSig(scene, doc) };
  if (scene.type === "end") {
    const payload = qrPayload(doc.brief);
    // the player has no encoder: it keeps the matrix the server sent, which the server encodes fresh for every page
    lock.qr = payload ? (qrImpl?.(payload) ?? scene.lock?.qr) : undefined;
  }
  return lock;
}

/** A lock this code can draw as it is: same renderer, same layout epoch, same words. */
export const lockFresh = (s: Scene, doc: Pick<Doc, "brief" | "aspect" | "style">) =>
  !!s.lock && s.lock.ep === LAYOUT_EPOCH && s.lock.sig === lockSig(s, doc) && s.lock.rv === RENDERER_VERSION;

/** Re-lays out only scenes whose lock is stale; untouched scenes keep object identity. */
export function relayout(doc: Doc, measure: Measure = defaultMeasure, nowMs?: number): Doc {
  let changed = false;
  const scenes = doc.scenes.map((s) => {
    if (lockFresh(s, doc)) return s;
    changed = true;
    return { ...s, lock: layoutScene(s, doc, measure, nowMs) };
  });
  // a doc laid out by this renderer says so
  if (!changed && doc.renderer === RENDERER_VERSION) return doc;
  return { ...doc, renderer: RENDERER_VERSION, scenes: changed ? scenes : doc.scenes };
}
