"use client";
import type { Brief, Doc, Scene } from "@/packages/renderer/core";
import { graphemesSafe, hasDeva, istToday, isRegional, nanoid } from "@/packages/renderer/core";
import { director, reconcile } from "@/packages/renderer/director";
import type { Fill } from "@/lib/fill";

/** Today in India: an offer ending "today" is still on until midnight in India, whatever the phone's time zone. */
export const todayISO = () => istToday();
/** Length as a person counts it: one Devanagari letter with its vowel sign is one, not two or three. */
export const glen = (s: string) => graphemesSafe(s).length;

/** The default last line of a video, in the brief's own language. */
export const DEFAULT_CTAS = { en: "Visit today", hinglish: "Aaj hi aaiye", hi: "आज ही आइए" } as const;
/**
 * The brief's language follows what the shop writes: Devanagari makes it Hindi, otherwise the screen's language.
 * A default call to action follows along, so a Hindi promo never ends in Latin letters.
 */
export function withLang(b: Brief, ui: "en" | "hi-Latn"): Brief {
  if (isRegional(b.lang)) return b;
  const lang: Brief["lang"] = hasDeva(b.name + b.oneLiner + b.points.map((p) => p.text).join("")) ? "hi" : ui === "en" ? "en" : "hinglish";
  if (lang === b.lang) return b;
  const isDefault = (Object.values(DEFAULT_CTAS) as string[]).includes(b.cta.text);
  return { ...b, lang, cta: isDefault ? { ...b.cta, text: DEFAULT_CTAS[lang] } : b.cta };
}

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
const isDefaultCta = (t: string) => (Object.values(DEFAULT_CTAS) as string[]).includes(t);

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
  if (c.text && (empty(b.cta.text) || isDefaultCta(b.cta.text))) { next.cta.text = c.text; marks.cta = c.text; }
  if (c.phone && empty(b.cta.phone)) { next.cta.phone = c.phone; marks.phone = c.phone; }
  if (c.address && empty(b.cta.address)) { next.cta.address = c.address; marks.address = c.address; }
  if (c.url && empty(b.cta.url)) { next.cta.url = c.url; marks.url = c.url; }
  if (f.offer) {
    const o = { ...(b.offer || {}) };
    let any = false;
    // a filled offer is only taken when it is a real saving: a price that went up is dropped, never struck out
    const real = f.offer.oldPrice === undefined || f.offer.newPrice === undefined || f.offer.newPrice < f.offer.oldPrice;
    if (real && f.offer.oldPrice !== undefined && o.oldPrice === undefined) { o.oldPrice = f.offer.oldPrice; any = true; }
    if (real && f.offer.newPrice !== undefined && o.newPrice === undefined) { o.newPrice = f.offer.newPrice; any = true; }
    if (f.offer.endsOn && !o.endsOn) { o.endsOn = f.offer.endsOn; any = true; }
    if (any) { next.offer = o; marks.offer = fieldValue.offer(o); }
  }
  return { brief: next, marks };
}

export type Missing = { field: string; msg: string }[];
export const LIMITS = { name: 40, oneLiner: 90, point: 60, cta: 40, label: 24, address: 120 } as const;
/** Field errors and the one thing still missing, in the screen's language. Lengths count letters as people do. */
export function validateBrief(b: Brief, ui: "en" | "hi-Latn" = "en"): { errors: Record<string, string>; missing: string | null } {
  const en = ui === "en";
  const e: Record<string, string> = {};
  const upTo = (n: number) => (en ? `Up to ${n} letters` : `${n} akshar tak`);
  if (!b.name.trim()) e.name = en ? "Write your shop's name" : "Dukaan ka naam likhiye";
  if (glen(b.name) > LIMITS.name) e.name = upTo(LIMITS.name);
  if (!b.oneLiner.trim()) e.oneLiner = en ? "Write one line for your customers" : "Grahakon ke liye ek line likhiye";
  if (glen(b.oneLiner) > LIMITS.oneLiner) e.oneLiner = upTo(LIMITS.oneLiner);
  b.points.forEach((p) => { if (glen(p.text) > LIMITS.point) e["points." + p.id] = upTo(LIMITS.point); });
  b.colors.forEach((c, i) => { if (!/^#[0-9a-fA-F]{6}$/.test(c)) e["colors." + i] = en ? "Pick a colour" : "Rang chuniye"; });
  if (b.cta.phone && !/^\+?[0-9 ]{8,15}$/.test(b.cta.phone)) e.phone = en ? "Write the phone number with 10 digits, like 98765 43210" : "Phone number 10 ank mein likhiye, jaise 98765 43210";
  if (b.cta.url && !/^https?:\/\/.{3,}/.test(b.cta.url)) e.url = en ? "Start the link with https://" : "Link https:// se shuru kijiye";
  if (!b.cta.text.trim()) e.cta = en ? "Write the last line, like: Visit today" : "Aakhri line likhiye, jaise: Aaj hi aaiye";
  if (glen(b.cta.text) > LIMITS.cta) e.cta = upTo(LIMITS.cta);
  if ((b.cta.address || "").length && glen(b.cta.address || "") > LIMITS.address) e.address = upTo(LIMITS.address);
  b.numbers.forEach((n) => {
    if (glen(n.label) > LIMITS.label) e["numbers." + n.id] = upTo(LIMITS.label);
    if (!Number.isFinite(n.value) || Math.abs(n.value) > 1e9) e["numbers." + n.id] = en ? "Use a number up to 1,00,00,00,000" : "1,00,00,00,000 tak ka number likhiye";
  });
  const o = b.offer || {};
  const bad = (v?: number) => v !== undefined && (!Number.isFinite(v) || v < 0 || v > 1e8);
  if (bad(o.oldPrice) || bad(o.newPrice)) e.offer = en ? "Prices must be between ₹0 and ₹10,00,00,000" : "Daam ₹0 se ₹10,00,00,000 ke beech hona chahiye";
  else if (o.oldPrice !== undefined && o.newPrice !== undefined && o.newPrice >= o.oldPrice) e.offer = en ? "Offer price must be lower than the regular price" : "Naya daam purane se kam hona chahiye";
  const pts = b.points.filter((p) => p.text.trim()).length;
  let missing: string | null = null;
  if (!b.name.trim()) missing = e.name;
  else if (!b.oneLiner.trim()) missing = e.oneLiner;
  else if (pts < 3) missing = en ? `Write ${3 - pts} more thing${3 - pts > 1 ? "s" : ""} customers love` : `${3 - pts} aur khaas baat likhiye`;
  else if (!b.cta.text.trim()) missing = e.cta;
  else if (Object.keys(e).length) missing = en ? "Fix the lines marked in red" : "Laal line wale khaane theek kijiye";
  return { errors: e, missing };
}
