import type { Brief, Doc, Script, StyleId } from "./core";
import { ensureContrast, isHex, labelsFor, regionalScript } from "./core";

export type Transition = "wipe" | "halftone-burn" | "shutter" | "paper-fold" | "bulb-flicker";
export type Style = {
  id: StyleId; label: string; labelHi: string;
  ground: string; ink: string; accents: string[]; panel: string;
  fonts: { display: string; displayWeight: number; deva: string; devaWeight: number; body: string };
  texture: "enamel" | "halftone" | "chips" | "columns" | "brick";
  border: "lotus" | "drop" | "rule" | "column" | "tube";
  transition: Transition;
};

export const STYLES: Record<StyleId, Style> = {
  truck: {
    id: "truck", label: "Truck Art", labelHi: "Truck art",
    ground: "#0F5E3A", ink: "#F6E9D2", accents: ["#D7261E", "#F07F13", "#F2B705"], panel: "#0A4329",
    fonts: { display: "Yatra One", displayWeight: 400, deva: "Yatra One", devaWeight: 400, body: "Baloo 2" },
    texture: "enamel", border: "lotus", transition: "wipe",
  },
  cinema: {
    id: "cinema", label: "Cinema Poster", labelHi: "Cinema poster",
    ground: "#F2E3C6", ink: "#1B1A17", accents: ["#D7261E", "#00707A", "#1B1A17"], panel: "#E6D2AC",
    fonts: { display: "Teko", displayWeight: 600, deva: "Rozha One", devaWeight: 400, body: "Hind" },
    texture: "halftone", border: "drop", transition: "halftone-burn",
  },
  kirana: {
    id: "kirana", label: "Kirana Board", labelHi: "Kirana board",
    ground: "#1F6B3A", ink: "#FFF3C4", accents: ["#F2B705", "#D7261E", "#FFF3C4"], panel: "#185630",
    fonts: { display: "Rubik Mono One", displayWeight: 400, deva: "Hind", devaWeight: 700, body: "Baloo 2" },
    texture: "chips", border: "rule", transition: "shutter",
  },
  akhbaar: {
    id: "akhbaar", label: "Akhbaar", labelHi: "Akhbaar",
    ground: "#EDE6D6", ink: "#141414", accents: ["#C8102E", "#141414", "#5A5348"], panel: "#E2D9C4",
    fonts: { display: "Alfa Slab One", displayWeight: 400, deva: "Rozha One", devaWeight: 400, body: "Hind" },
    texture: "columns", border: "column", transition: "paper-fold",
  },
  neon: {
    id: "neon", label: "Neon Chowk", labelHi: "Neon chowk",
    ground: "#2B1E2F", ink: "#F6E9D2", accents: ["#FF4FA3", "#3FE0D0", "#F2B705"], panel: "#3A2A3F",
    fonts: { display: "Baloo 2", displayWeight: 700, deva: "Baloo 2", devaWeight: 700, body: "Baloo 2" },
    texture: "brick", border: "tube", transition: "bulb-flicker",
  },
};

export type Palette = { ground: string; ink: string; panel: string; a: string[]; s: Style };
const pCache = new Map<string, Palette>();
/** Extra fills a palette can fall back on when brand colours repeat one of the style's own. */
const SPARE = ["#00707A", "#E0218A", "#3F8F3A", "#7A3E9D", "#F07F13", "#D7261E", "#F2B705"];
const near = (x: string, y: string) => x.toLowerCase() === y.toLowerCase();
/**
 * Brand pins replace the style's accents in order; ground and panel stay the style's own. A colour is never used
 * twice, and never the same as the ground, so two cards side by side can always be told apart.
 */
export function palette(styleId: StyleId, brief: Pick<Brief, "colors">): Palette {
  const key = styleId + (brief.colors || []).join("");
  const hit = pCache.get(key); if (hit) return hit;
  const s = STYLES[styleId];
  const brand = (brief.colors || []).filter(isHex).slice(0, 3);
  const a: string[] = [];
  for (const c of [...brand, ...s.accents, ...SPARE]) {
    if (a.length >= 3) break;
    if (near(c, s.ground) || a.some((x) => near(x, c))) continue;
    a.push(c);
  }
  const p = { ground: s.ground, ink: ensureContrast(s.ink, s.ground), panel: s.panel, a, s };
  pCache.set(key, p);
  return p;
}
/** Text colour for a fill: always 4.5:1 or better, at every size. */
export function textOn(fg: string, bg: string, _px?: number) { void _px; return ensureContrast(fg, bg); }

/** The families a style draws with, plus each regional script's families when the doc uses that script. */
export function fontFiles(styleId: StyleId, scripts: Script[] = []): string[] {
  const f = STYLES[styleId].fonts;
  return Array.from(new Set([f.display, f.deva, f.body, "Baloo 2", "Rozha One", ...scripts.flatMap(scriptFamilies)]));
}

// ---- regional scripts ----
type Regional = Exclude<Script, "latn" | "deva">;
/**
 * Baloo 2 and Hind both have a sibling per script, so a Gujarati or Tamil promo keeps the family look it has in
 * Hindi. Baloo's siblings are variable (400 to 800) and carry the painted looks; Hind's (700 only) carry the
 * newsprint and poster body. Malayalam and Gurmukhi have no Hind sibling, so Baloo serves both parts there.
 */
export const SCRIPT_FONTS: Record<Regional, { baloo: string; hind?: string }> = {
  gujr: { baloo: "Baloo Bhai 2", hind: "Hind Vadodara" },
  beng: { baloo: "Baloo Da 2", hind: "Hind Siliguri" },
  taml: { baloo: "Baloo Thambi 2", hind: "Hind Madurai" },
  telu: { baloo: "Baloo Tammudu 2", hind: "Hind Guntur" },
  knda: { baloo: "Baloo Tamma 2", hind: "Hind Mysuru" },
  mlym: { baloo: "Baloo Chettan 2" },
  guru: { baloo: "Baloo Paaji 2" },
};
/** Their own manifest, with a version in the name: everything under /f/ is cached as immutable for a year. */
export const SCRIPT_MANIFEST = "/f/scripts-1.json";
/**
 * The video fonts' manifest. The rupee sign has a tiny file of its own in every family, so a price never pulls in a
 * whole Devanagari file, and Baloo 2 is one variable file for every weight.
 */
export const FONT_MANIFEST = "/f/fonts-2.json";

/** Every character a doc can draw: its words, the words scenes add by themselves, and the signs of numbers and prices. */
export function docChars(doc: Pick<Doc, "brief" | "scenes">): Set<number> {
  const b = doc.brief;
  const s = [b.name, b.oneLiner, b.cta.text, b.cta.phone || "", b.cta.address || "", ...b.points.map((p) => p.text), ...b.numbers.map((n) => n.label + n.suffix),
    ...Object.values(labelsFor(b)), ...doc.scenes.flatMap((x) => Object.values(x.text)), "0123456789₹%+,.: abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ…-"].join("");
  return new Set(Array.from(s).map((c) => c.codePointAt(0)!));
}
/** Whether a font face's unicode-range holds any of these characters. A face without a range holds everything. */
export function covers(range: string, chars: Set<number>) {
  if (!range) return true;
  const spans = range.split(",").map((r) => r.trim().replace(/^U\+/i, "").split("-").map((h) => parseInt(h, 16)));
  for (const c of chars) for (const [a, z] of spans) if (c >= a && c <= (z ?? a)) return true;
  return false;
}
/** Every regional family after Baloo 2 in a font stack, so a line in any script finds its letters wherever it is drawn. */
export const FALLBACK = "'Baloo 2'," + Object.values(SCRIPT_FONTS).map((f) => `'${f.baloo}'`).join(",");

export function scriptFamilies(sc: Script): string[] {
  const f = SCRIPT_FONTS[sc as Regional];
  return f ? [f.baloo, ...(f.hind ? [f.hind] : [])] : [];
}
/** One family per style for each regional script: Hind's sibling where the style is a newspaper or a poster's body. */
export function scriptFont(styleId: StyleId, kind: "display" | "body", sc: Script): { family: string; weight: number } | null {
  const f = SCRIPT_FONTS[sc as Regional];
  if (!f) return null;
  const sharp = styleId === "akhbaar" || (styleId === "cinema" && kind === "body");
  if (sharp && f.hind) return { family: f.hind, weight: 700 };
  if (kind === "body") return { family: f.baloo, weight: sharp ? 600 : 700 };
  return { family: f.baloo, weight: styleId === "neon" ? 700 : 800 };
}

/** The regional scripts a doc's words are written in: the brief, hand-edited scene words and the scene labels. */
export function docScripts(doc: Pick<Doc, "brief" | "scenes">): Script[] {
  const b = doc.brief;
  const words = [b.name, b.oneLiner, b.cta.text, b.cta.address || "", ...b.points.map((p) => p.text), ...b.numbers.map((n) => n.label),
    ...Object.values(b.labels || {}), ...doc.scenes.flatMap((s) => Object.values(s.text))];
  const out = new Set<Script>();
  for (const w of words) { const sc = w && regionalScript(w); if (sc) out.add(sc); }
  return [...out];
}
