// zod schemas shared by client and server. Unknown keys are stripped; a doc that fails is never stored.
import { z } from "zod";
import { RENDERERS, graphemesSafe } from "@/packages/renderer/core";

/** A text field limited by letters as people count them (a Devanagari letter with its vowel sign is one), not code units. */
const letters = (n: number) => z.string().max(n * 4).refine((s) => graphemesSafe(s).length <= n, { message: `max_${n}_letters` });

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const style = z.enum(["truck", "cinema", "kirana", "akhbaar", "neon"]);
const box4 = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const block = z.object({
  lines: z.array(z.string().max(200)).max(12), px: z.number(), family: z.string().max(40), weight: z.number(),
  box: box4, align: z.enum(["left", "center"]), gap: z.number().min(0).max(400).optional(), overflow: z.boolean().optional(),
});
export const LANGS = ["en", "hi", "hinglish", "mr", "gu", "bn", "ta", "te", "kn", "ml", "pa"] as const;
export const PHONE_RE = /^\+?[0-9 ]{8,15}$/;
export const URL_RE = /^https?:\/\//;
export const BriefSchema = z.object({
  lang: z.enum(LANGS),
  name: letters(40),
  oneLiner: letters(90),
  points: z.array(z.object({ id: z.string().max(12), text: letters(60) })).max(6),
  numbers: z.array(z.object({
    id: z.string().max(12), value: z.number().finite().min(-1e9).max(1e9),
    prefix: z.enum(["", "₹", "Rs", "#"]), suffix: z.enum(["", "+", "%", "k", "L", "x", " saal", " seats"]),
    label: letters(24), sample: z.boolean(),
  })).max(4),
  colors: z.array(hex).max(3),
  logo: z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/), w: z.number().int().min(1).max(512), h: z.number().int().min(1).max(512), tint: z.boolean() }).optional(),
  photos: z.array(z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/), w: z.number().int().min(1).max(1280), h: z.number().int().min(1).max(1280) })).max(3).optional(),
  cta: z.object({
    text: letters(40),
    phone: z.string().regex(PHONE_RE).optional().or(z.literal("")),
    address: letters(120).optional(),
    url: z.string().max(120).regex(URL_RE).optional().or(z.literal("")),
  }),
  offer: z.object({
    oldPrice: z.number().min(0).max(1e8).optional(), newPrice: z.number().min(0).max(1e8).optional(),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  }).optional(),
  // a translated copy's own words for the price tag and the countdown, and its name in Latin letters for link previews
  labels: z.object({ priceTag: z.string().max(24), countdown: z.string().max(40), daysLeft: z.string().max(24) }).partial().optional(),
  nameLatin: letters(40).optional(),
});
/** Text slots are short names like head, sub, p0, lab2, cap, em. A record with any key would take junk without limit. */
const slot = z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,11}$/);
const fewKeys = (max: number) => (r: Record<string, unknown>) => Object.keys(r).length <= max;
/** Layout keys: the text slots plus the scene's own words and shapes, which start with an underscore (_old, _v0). */
const layoutKey = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,15}$/);
export const SceneSchema = z.object({
  id: z.string().min(1).max(12),
  type: z.enum(["shutter", "meter", "kite", "magazine", "phone", "ladoo", "seal", "price", "countdown", "end", "photo"]),
  variant: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  durMs: z.number().min(500).max(12000),
  inMs: z.number().min(0).max(12000),
  speed: z.number().min(0.5).max(2),
  source: z.array(z.string().max(24)).max(12),
  text: z.record(slot, z.string().max(120)).refine(fewKeys(12), "too_many_text_keys"),
  style: style.optional(),
  edited: z.array(z.string().max(24)).max(40),
  userAdded: z.boolean().optional(),
  lock: z.object({
    rv: z.string().max(12), ep: z.number().int().min(0).max(1000).optional(), aspect: z.enum(["9:16", "1:1", "16:9"]), style,
    blocks: z.record(layoutKey, block).refine(fewKeys(20), "too_many_blocks"),
    rects: z.record(layoutKey, box4).refine(fewKeys(24), "too_many_rects").optional(),
    days: z.number().int().min(0).max(9999).optional(), qr: z.object({ n: z.number().int().max(177), bits: z.string().max(31329).regex(/^[01]*$/) }).optional(),
    sig: z.string().max(24),
  }).optional(),
});
export const DocSchema = z.object({
  schema: z.literal(1),
  // only a player that was really shipped: this value is written into the share page's script URL
  renderer: z.enum(RENDERERS as unknown as [string, ...string[]]),
  brief: BriefSchema,
  seed: z.number().int().min(1).max(1e6),
  style,
  aspect: z.enum(["9:16", "1:1", "16:9"]),
  lengthSec: z.union([z.literal(10), z.literal(15), z.literal(30), z.literal(45), z.literal(60)]),
  scenes: z.array(SceneSchema).max(20),
}).superRefine((d, ctx) => {
  const total = d.scenes.reduce((a, s) => a + s.durMs, 0);
  if (total > 60500) ctx.addIssue({ code: "custom", message: "total_too_long" });
  if (jsonbBytes(d) > DOC_BYTES) ctx.addIssue({ code: "custom", message: "doc_too_big" });
});
export type DocIn = z.infer<typeof DocSchema>;

/** Kept under the database's 65,536-byte CHECK on doc::text, with room for number formatting. */
export const DOC_BYTES = 63000;
/** A separator count: jsonb prints a space after every ':' and every ',' between items. */
function seps(v: unknown): number {
  if (Array.isArray(v)) return Math.max(0, v.length - 1) + v.reduce((a: number, x) => a + seps(x), 0);
  if (v && typeof v === "object") {
    const vals = Object.values(v as Record<string, unknown>).filter((x) => x !== undefined);
    return vals.length + Math.max(0, vals.length - 1) + vals.reduce((a: number, x) => a + seps(x), 0);
  }
  return 0;
}
/**
 * What the database will measure: UTF-8 bytes, not characters (Devanagari is 3 bytes a letter), plus the spaces jsonb
 * adds when it prints the doc back as text. A zod check on JSON.stringify(d).length let a 69,369-byte Hindi doc through.
 */
export function jsonbBytes(d: unknown) {
  return new TextEncoder().encode(JSON.stringify(d)).length + seps(d);
}

export const projectIdRe = /^[A-Za-z0-9_-]{10}$/;
export const CreateSchema = z.object({ id: z.string().regex(projectIdRe), doc: DocSchema });
export const PutSchema = z.object({ baseVersion: z.number().int().min(1), doc: DocSchema });
export const PublishSchema = z.object({ visibility: z.enum(["unlisted", "public"]), ownsOrPermitted: z.boolean().optional() });
export const ReportSchema = z.object({ reason: z.enum(["impersonation", "misleading", "offensive", "spam", "other"]), note: z.string().max(500).optional() });
export const AuthSchema = z.object({ email: z.string().email().max(120), password: z.string().min(8).max(200), name: z.string().max(60).optional(), mode: z.enum(["signin", "signup"]) });
