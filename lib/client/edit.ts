"use client";
import type { Brief, Doc, Scene } from "@/packages/renderer/core";
import { isRegional, nanoid } from "@/packages/renderer/core";
import { director, reconcile } from "@/packages/renderer/director";
import type { Fill } from "@/lib/fill";

export const todayISO = () => new Date().toISOString().slice(0, 10);

/** Brief edits re-run the director but keep the storyboard's look; only scenes reading that field relayout. */
export function rebrief(doc: Doc, brief: Brief): Doc {
  if (!doc.scenes.length) return { ...doc, brief };
  const fresh = director(brief, doc.seed, doc.lengthSec, todayISO());
  return { ...doc, brief, scenes: reconcile(doc.scenes, fresh, true) };
}
export function make(doc: Doc): Doc {
  return { ...doc, scenes: reconcile(doc.scenes, director(doc.brief, doc.seed, doc.lengthSec, todayISO())) };
}
export function reshuffle(doc: Doc): Doc {
  const seed = doc.seed + 1;
  return { ...doc, seed, scenes: reconcile(doc.scenes, director(doc.brief, seed, doc.lengthSec, todayISO())) };
}
export function patchScene(doc: Doc, id: string, fn: (s: Scene) => Scene): Doc {
  return { ...doc, scenes: doc.scenes.map((s) => (s.id === id ? fn(s) : s)) };
}
export function markEdited(s: Scene, key: string): Scene {
  return s.edited.includes(key) ? s : { ...s, edited: [...s.edited, key] };
}

/** What the parchi shows for a field, as one string: a filled field keeps its haldi underline while this still matches. */
export const fieldValue = {
  number: (n: Brief["numbers"][number]) => `${n.value}|${n.label}`,
  offer: (o: Brief["offer"]) => `${o?.oldPrice ?? ""}|${o?.newPrice ?? ""}|${o?.endsOn ?? ""}`,
};
/** blankBrief's call to action: a default, not something the owner typed, so a spoken one may replace it. */
const DEFAULT_CTA = "Aaj hi aaiye";

/**
 * Puts a voice or message fill into the parchi without overwriting anything the owner already typed: empty lines
 * and the placeholder name take the new words, new points go into empty slots and then below (6 at most).
 * marks names every field it filled, with the value it put there, for the haldi underline.
 */
export function mergeFill(b: Brief, f: Fill, placeholder: string): { brief: Brief; marks: Record<string, string> } {
  const marks: Record<string, string> = {};
  const empty = (s?: string) => !s || !s.trim();
  const next: Brief = { ...b, cta: { ...b.cta } };
  if (f.lang && !isRegional(b.lang)) next.lang = f.lang;
  if (f.name && (empty(b.name) || b.name === placeholder)) { next.name = f.name; marks.name = f.name; }
  if (f.oneLiner && empty(b.oneLiner)) { next.oneLiner = f.oneLiner; marks.oneLiner = f.oneLiner; }
  if (f.points?.length) {
    const have = new Set(b.points.map((p) => p.text.trim().toLowerCase()).filter(Boolean));
    const fresh = f.points.filter((t) => !have.has(t.trim().toLowerCase()));
    const pts = b.points.map((p) => {
      if (p.text.trim() || !fresh.length) return p;
      const text = fresh.shift()!; marks["points." + p.id] = text;
      return { ...p, text };
    });
    while (fresh.length && pts.length < 6) { const p = { id: "p" + nanoid(5), text: fresh.shift()! }; marks["points." + p.id] = p.text; pts.push(p); }
    next.points = pts;
  }
  if (f.numbers?.length) {
    const have = new Set(b.numbers.map((n) => n.label.trim().toLowerCase()));
    const nums = b.numbers.slice();
    for (const n of f.numbers) {
      if (nums.length >= 4 || have.has(n.label.trim().toLowerCase())) continue;
      const item = { id: "n" + nanoid(5), value: n.value, prefix: n.prefix, suffix: n.suffix, label: n.label, sample: false };
      nums.push(item); marks["numbers." + item.id] = fieldValue.number(item);
    }
    next.numbers = nums;
  }
  const c = f.cta || {};
  if (c.text && (empty(b.cta.text) || b.cta.text === DEFAULT_CTA)) { next.cta.text = c.text; marks.cta = c.text; }
  if (c.phone && empty(b.cta.phone)) { next.cta.phone = c.phone; marks.phone = c.phone; }
  if (c.address && empty(b.cta.address)) { next.cta.address = c.address; marks.address = c.address; }
  if (c.url && empty(b.cta.url)) { next.cta.url = c.url; marks.url = c.url; }
  if (f.offer) {
    const o = { ...(b.offer || {}) };
    let any = false;
    if (f.offer.oldPrice !== undefined && o.oldPrice === undefined) { o.oldPrice = f.offer.oldPrice; any = true; }
    if (f.offer.newPrice !== undefined && o.newPrice === undefined) { o.newPrice = f.offer.newPrice; any = true; }
    if (f.offer.endsOn && !o.endsOn) { o.endsOn = f.offer.endsOn; any = true; }
    if (any) { next.offer = o; marks.offer = fieldValue.offer(o); }
  }
  return { brief: next, marks };
}

export type Missing = { field: string; msg: string }[];
export function validateBrief(b: Brief): { errors: Record<string, string>; missing: string | null } {
  const e: Record<string, string> = {};
  if (!b.name.trim()) e.name = "Dukaan ka naam likho";
  if (b.name.length > 40) e.name = "40 akshar tak";
  if (!b.oneLiner.trim()) e.oneLiner = "Ek line likho";
  if (b.oneLiner.length > 90) e.oneLiner = "90 akshar tak";
  b.points.forEach((p) => { if (p.text.length > 60) e["points." + p.id] = "60 akshar tak"; });
  b.colors.forEach((c, i) => { if (!/^#[0-9a-fA-F]{6}$/.test(c)) e["colors." + i] = "Rang aise likho: #D7261E"; });
  if (b.cta.phone && !/^\+?[0-9 ]{8,15}$/.test(b.cta.phone)) e.phone = "Phone number sahi likho (8 se 15 ank)";
  if (b.cta.url && !/^https?:\/\/.{3,}/.test(b.cta.url)) e.url = "Link https:// se shuru karo";
  if (!b.cta.text.trim()) e.cta = "Bulawa likho, jaise: Aaj hi aaiye";
  b.numbers.forEach((n) => { if (n.label.length > 24) e["numbers." + n.id] = "24 akshar tak"; });
  const pts = b.points.filter((p) => p.text.trim()).length;
  let missing: string | null = null;
  if (!b.name.trim()) missing = "Dukaan ka naam likho";
  else if (!b.oneLiner.trim()) missing = "Ek line likho";
  else if (pts < 3) missing = `${3 - pts} point aur likho`;
  else if (!b.cta.text.trim()) missing = "Bulawa likho";
  else if (Object.keys(e).length) missing = "Laal line wale khane theek karo";
  return { errors: e, missing };
}
