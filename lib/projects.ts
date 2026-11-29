import { randomBytes } from "node:crypto";
import { REGIONAL, isRegional } from "@/packages/renderer/core";
import type { DocIn } from "./schema";

export const LIMITS = { guest: 10, member: 100, system: 1000 } as const;
export function newProjectId() {
  const a = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const b = randomBytes(10); let s = ""; for (const x of b) s += a[x % 62];
  return s;
}
/** A translated copy keeps its language in the title, "Sharma Mithai (ગુજરાતી)", so the two shops are told apart in the lane. */
export function titleOf(doc: DocIn) {
  const b = doc.brief;
  if (isRegional(b.lang)) {
    const tag = ` (${REGIONAL[b.lang].native})`;
    return ((b.nameLatin || b.name || "Bina naam ki dukaan").slice(0, 80 - tag.length) + tag).slice(0, 80);
  }
  return (b.name || "Bina naam ki dukaan").slice(0, 80);
}

export const PLACEHOLDER_NAME = "Aapki dukaan ka naam";
/** Remix and "Doosri dukaan ke liye": keep the template, clear the brand. */
export function clearBrand(doc: DocIn): DocIn {
  const old = doc.brief;
  const secrets = [old.name, old.nameLatin, old.cta.phone, old.cta.address, old.cta.url].filter((s): s is string => !!s && s.trim().length > 1);
  const brief = {
    ...old,
    name: PLACEHOLDER_NAME,
    nameLatin: undefined,
    logo: undefined,
    photos: undefined,
    cta: { text: old.cta.text, phone: "", address: "", url: "" },
  };
  // the photos are that shop's own goods, so their scenes leave with them
  const scenes = doc.scenes.filter((s) => s.type !== "photo").map((s) => {
    const text: Record<string, string> = {};
    for (const [k, v] of Object.entries(s.text)) if (!secrets.some((x) => v.includes(x))) text[k] = v;
    const { lock: _drop, ...rest } = s;
    return { ...rest, text };
  });
  return { ...doc, brief, scenes } as DocIn;
}

export function rowMeta(doc: DocIn) {
  return { style: doc.style, aspect: doc.aspect, length_sec: doc.lengthSec, renderer_version: doc.renderer, schema_version: doc.schema };
}
