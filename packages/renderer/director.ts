// The director: a pure, deterministic function from a brief and a take number to a storyboard. No AI.
import type { Brief, Doc, Scene, SceneType } from "./core";
import { canonicalJSON, fnv1a, formatNumber, formatPrice, hasIndic, labelsFor, mulberry32, photoKey } from "./core";

const OFFER_RE = /\d+\s*%|₹\s*\d+|rs\.?\s*\d+|\boff\b|sale|offer|छूट|ऑफ़र/i;
const ONLINE_RE = /\b(app|website|online|order)\b|ऐप|वेबसाइट|ऑनलाइन/i;

type Beat = { type: SceneType; source: string[]; variant?: 0 | 1 | 2; optional?: number; text?: Record<string, string> };

function words(s: string) { return s.trim() ? s.trim().split(/\s+/).length : 0; }
function readMs(s: string) { return (words(s) / (hasIndic(s) ? 2.2 : 2.6)) * 1000; }

export function sceneId(type: string, source: string[], occ: number) {
  return (fnv1a(type + "|" + (source[0] || "") + "|" + occ).toString(36) + "00000000").slice(0, 8);
}

export function director(brief: Brief, seed: number, lengthSec: Doc["lengthSec"] = 15, todayISO?: string): Scene[] {
  const rng = mulberry32((fnv1a(canonicalJSON(brief)) ^ seed) >>> 0);
  const beats: Beat[] = [];
  const name = brief.name.trim();
  // hook
  if (brief.logo && name.length <= 14) beats.push({ type: "seal", source: ["name"] });
  else beats.push({ type: "shutter", source: ["name", "oneLiner"] });
  // offer
  const o = brief.offer;
  // a price scene only for a real saving: a price that went up is never drawn struck out
  if (o?.oldPrice != null && o?.newPrice != null && o.newPrice < o.oldPrice) beats.push({ type: "price", source: ["offer"] });
  else {
    if (OFFER_RE.test(brief.oneLiner)) beats.push({ type: "shutter", source: ["oneLiner"], variant: 1 });
    else {
      const hit = brief.points.find((p) => OFFER_RE.test(p.text));
      if (hit) beats.push({ type: "shutter", source: ["points." + hit.id], variant: 1 });
    }
  }
  // product photos come right after the hook and the offer: show the thing, then talk about it
  (brief.photos || []).slice(0, 3).forEach((ph, i) => beats.push({ type: "photo", source: [photoKey(ph.hash)], optional: i === 0 ? undefined : i === 1 ? 3 : 2 }));
  if (ONLINE_RE.test(brief.oneLiner)) beats.push({ type: "phone", source: ["oneLiner"], optional: 3 });
  // points: one card each. A long video gives every point a scene of its own instead of holding one card still
  const pts = brief.points.filter((p) => p.text.trim());
  const long = lengthSec >= 30;
  if (long && pts.length) pts.slice(0, 6).forEach((p, i) => beats.push({ type: "kite", source: ["points." + p.id], optional: i >= 3 ? 3 : undefined }));
  else if (pts.length >= 1 && pts.length <= 3) beats.push({ type: "kite", source: pts.map((p) => "points." + p.id) });
  // a short video cannot give six cards their 1.5 s each: it shows the first three, which the owner put first
  else if (pts.length >= 4 && lengthSec <= 15) beats.push({ type: "kite", source: pts.slice(0, 3).map((p) => "points." + p.id) });
  else if (pts.length >= 4) beats.push({ type: "magazine", source: pts.slice(0, 6).map((p) => "points." + p.id) });
  // numbers: only ones the shop wrote; an empty or zero number draws nothing
  const nums = brief.numbers.filter((n) => Number.isFinite(n.value) && n.value !== 0);
  if (nums.length === 1 || nums.length === 2 || (long && nums.length)) nums.forEach((n, i) => beats.push({ type: "meter", source: ["numbers." + n.id], optional: i >= 1 ? 4 : undefined }));
  else if (nums.length >= 3) beats.push({ type: "meter", source: nums.map((n) => "numbers." + n.id), variant: 2 });
  // a chart only compares like with like, and never draws a negative bar
  const groups = new Map<string, string[]>();
  for (const n of nums) { if (n.value < 0) continue; const k = n.prefix + "|" + n.suffix; groups.set(k, [...(groups.get(k) || []), "numbers." + n.id]); }
  const g = [...groups.values()].find((v) => v.length >= 2);
  if (g) beats.push({ type: "ladoo", source: g, optional: 1 });
  if (o?.endsOn && (!todayISO || o.endsOn >= todayISO)) beats.push({ type: "countdown", source: ["offer"], optional: 2 });
  beats.push({ type: "end", source: ["cta", "name"] });

  // never the same type twice in a row
  for (let i = 1; i < beats.length - 1; i++) {
    if (beats[i].type === beats[i - 1].type) {
      const j = beats.findIndex((b, k) => k > i && k < beats.length - 1 && b.type !== beats[i].type);
      if (j > 0) [beats[i], beats[j]] = [beats[j], beats[i]];
    }
  }

  // drop optional beats until every scene's minimum fits
  const totalMs = lengthSec * 1000;
  const need = (l: Beat[]) => l.reduce((a, b, i) => a + minFor(b.type, b.source.length, i, l.length), 0);
  let list = beats.slice();
  for (const level of [1, 2, 3, 4]) {
    if (need(list) <= totalMs) break;
    list = list.filter((b) => b.optional !== level);
  }
  while (need(list) > totalMs && list.length > 2) list.splice(list.length - 2, 1);

  const occ = new Map<string, number>();
  const scenes: Scene[] = list.map((b) => {
    const key = b.type + (b.source[0] || "");
    const n = occ.get(key) || 0; occ.set(key, n + 1);
    const variant = b.variant ?? (b.type === "meter" ? (Math.floor(rng() * 2) as 0 | 1) : (Math.floor(rng() * 3) as 0 | 1 | 2));
    return { id: sceneId(b.type, b.source, n), type: b.type, variant, durMs: 0, inMs: 0, speed: 1, source: b.source, text: b.text || {}, edited: [] };
  });
  // reshuffles also swap the order of the middle beats a little, so takes feel different
  if (scenes.length > 3 && seed > 1) {
    const mid = scenes.slice(1, -1);
    for (let i = mid.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [mid[i], mid[j]] = [mid[j], mid[i]]; }
    for (let i = 1; i < mid.length; i++) if (mid[i].type === mid[i - 1].type && i + 1 < mid.length) [mid[i], mid[i + 1]] = [mid[i + 1], mid[i]];
    scenes.splice(1, mid.length, ...mid);
  }
  assignDurations(scenes, brief, lengthSec);
  return scenes;
}

/** The shortest a scene may be: long enough to move in and then be read for a second. */
function minFor(type: SceneType, n: number, idx: number, count: number) {
  const base: Record<SceneType, number> = { shutter: 2400, meter: 3000, kite: 3000, magazine: 0, phone: 2800, ladoo: 3000, seal: 2400, price: 3200, countdown: 3000, end: 3000, photo: 2800 };
  let m = type === "magazine" ? Math.max(3000, 1500 * n) : type === "kite" ? Math.max(2600, 900 + 800 * n) : base[type];
  if (idx === 0) m = Math.min(m, 2400);
  if (idx === count - 1) m = Math.max(m, 3000);
  return m;
}

/** The words a scene actually shows, for its reading time. */
function shownText(s: Scene, b: Brief) {
  const L = labelsFor(b);
  const pt = (r: string) => b.points.find((p) => "points." + p.id === r)?.text || "";
  const num = (r: string) => { const n = b.numbers.find((x) => "numbers." + x.id === r); return n ? formatNumber(n, n.value, b.lang) + " " + n.label : ""; };
  switch (s.type) {
    case "shutter": return s.source[0] === "name" ? b.name + " " + b.oneLiner : (s.source[0] === "oneLiner" ? b.oneLiner : pt(s.source[0])) + " " + b.name;
    case "kite": case "magazine": return s.source.map(pt).join(" ");
    case "meter": case "ladoo": return s.source.map(num).join(" ");
    case "price": { const o = b.offer || {}; return [b.name, o.oldPrice != null ? formatPrice(o.oldPrice) : "", L.priceTag, o.newPrice != null ? formatPrice(o.newPrice) : "", "20% " + L.off].join(" "); }
    case "countdown": return [L.countdown, "12", L.daysLeft].join(" ");
    case "end": return [b.name, b.cta.text, b.cta.phone, b.cta.address].filter(Boolean).join(" ");
    case "phone": return [b.name, b.oneLiner].join(" ");
    case "seal": return b.name;
    case "photo": return "";
  }
}

/** How much of the spare time a scene gets: the offer first, then the proof (points, numbers), then the rest. */
const WEIGHT: Record<SceneType, number> = { price: 1.5, countdown: 1.2, kite: 1.3, magazine: 1.3, meter: 1.2, ladoo: 1.2, photo: 1.1, phone: 1, seal: 0.8, shutter: 0.8, end: 0.9 };

function naturalMs(s: Scene, b: Brief, idx: number, n: number) {
  const reveal = s.type === "magazine" || s.type === "kite" ? 500 + s.source.length * 230 : 1400;
  return Math.max(minFor(s.type, s.source.length, idx, n), reveal + readMs(shownText(s, b)) + 1000);
}

/**
 * Scale to lengthSec, clamp, redistribute, round to 100 ms (3 whole frames at 30 fps); the sum is exact. The title and
 * the contact card are capped near 4 s in a short video, so the middle (the offer and the proof) gets the time.
 */
export function assignDurations(scenes: Scene[], b: Brief, lengthSec: number) {
  const total = lengthSec * 1000, n = scenes.length;
  if (!n) return;
  const nat = scenes.map((s, i) => naturalMs(s, b, i, n));
  const mins = scenes.map((s, i) => minFor(s.type, s.source.length, i, n));
  const edgeCap = Math.min(7000, Math.max(4000, total * 0.12));
  const caps = scenes.map((s, i) => Math.max(mins[i], i === 0 || i === n - 1 ? edgeCap : 9000));
  let d = nat.map((x, i) => Math.min(caps[i], Math.max(mins[i], x)));
  for (let pass = 0; pass < 12; pass++) {
    const rem = total - d.reduce((a, x) => a + x, 0);
    if (Math.abs(rem) < 1) break;
    const free = d.map((x, i) => (rem > 0 ? x < caps[i] : x > mins[i]));
    if (!free.some(Boolean)) {
      // nothing left to grow: lift every cap (a long video with little to say holds each scene a little longer)
      if (rem > 0) { for (let i = 0; i < n; i++) caps[i] = 12000; continue; }
      break;
    }
    const wsum = d.reduce((a, x, i) => a + (free[i] ? WEIGHT[scenes[i].type] * x : 0), 0) || 1;
    d = d.map((x, i) => (free[i] ? Math.min(caps[i], Math.max(mins[i], x + (rem * WEIGHT[scenes[i].type] * x) / wsum)) : x));
  }
  let units = d.map((x) => Math.max(14, Math.round(x / 100)));
  let diff = lengthSec * 10 - units.reduce((a, x) => a + x, 0);
  while (diff !== 0) {
    const order = units.map((u, i) => i).sort((a, c) => units[c] - units[a]);
    for (const i of order) {
      if (diff === 0) break;
      if (diff > 0 && units[i] < 120) { units[i]++; diff--; }
      else if (diff < 0 && units[i] > 14) { units[i]--; diff++; }
    }
    if (order.every((i) => (diff > 0 ? units[i] >= 120 : units[i] <= 14))) break;
  }
  scenes.forEach((s, i) => (s.durMs = units[i] * 100));
}

/**
 * Whether a brief has enough to say for a video of this length: no scene would have to hold still for long (the title
 * and contact card at most 7 s, any other scene at most 9 s). The form offers only the lengths a brief can fill.
 */
export function lengthFits(brief: Brief, lengthSec: Doc["lengthSec"], todayISO?: string) {
  if (lengthSec <= 15) return true;
  const sc = director(brief, 1, lengthSec, todayISO);
  return sc.every((s, i) => s.durMs <= (i === 0 || i === sc.length - 1 ? 7000 : 9000));
}

/** A new take keeps every hand edit: matched by first source key, edited fields copied back, user scenes kept in place. */
export function reconcile(oldScenes: Scene[], fresh: Scene[], keepLook = false): Scene[] {
  const used = new Set<string>();
  let out = fresh.map((s) => {
    const old = oldScenes.find((o) => !used.has(o.id) && !o.userAdded && o.source[0] === s.source[0] && o.type === s.type)
      || oldScenes.find((o) => !used.has(o.id) && !o.userAdded && o.source[0] === s.source[0]);
    if (!old) return s;
    used.add(old.id);
    const n: Scene = { ...s, id: old.id, edited: old.edited.slice(), text: { ...s.text }, lock: old.lock };
    if (keepLook) { n.variant = old.variant; if (old.style) n.style = old.style; }
    for (const k of old.edited) {
      if (k.startsWith("text.")) { const key = k.slice(5); if (old.text[key] !== undefined) n.text[key] = old.text[key]; }
      else if (k === "durMs") n.durMs = old.durMs;
      else if (k === "inMs") n.inMs = old.inMs;
      else if (k === "speed") n.speed = old.speed;
      else if (k === "variant") n.variant = old.variant;
      else if (k === "style") n.style = old.style;
      else if (k === "type") n.type = old.type;
    }
    if (old.text.em !== undefined) n.text.em = old.text.em;
    // the day count is never stored: it is counted from the viewer's date every time the video plays
    delete n.text.days;
    return n;
  });
  if (keepLook) {
    // a brief edit keeps the storyboard order the user is looking at
    const idx = (id: string) => { const i = oldScenes.findIndex((o) => o.id === id); return i < 0 ? 1e6 : i; };
    const last = out[out.length - 1];
    out = out.slice(0, -1).sort((a, b) => idx(a.id) - idx(b.id)).concat(last ? [last] : []);
  }
  // order edits and user-added scenes return to their old relative positions
  oldScenes.forEach((o, idx) => {
    if (o.userAdded) out.splice(Math.min(idx, out.length), 0, o);
    else if (o.edited.includes("order")) {
      const at = out.findIndex((s) => s.id === o.id);
      if (at >= 0) { const [m] = out.splice(at, 1); out.splice(Math.min(idx, out.length), 0, m); }
    }
  });
  return out;
}
