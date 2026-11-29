import { z } from "zod";
import { REGIONAL, REGIONAL_LANGS } from "@/packages/renderer/core";
import { aiOff, aiOn, takeUse } from "@/lib/ai";
import { getActor } from "@/lib/auth";
import { db } from "@/lib/db";
import { bad, checkOrigin, isCheckViolation, json, notFound, rateLimit, tooBig } from "@/lib/http";
import { LIMITS, newProjectId, rowMeta, titleOf } from "@/lib/projects";
import { DocSchema, type DocIn } from "@/lib/schema";
import { translatedDoc, translateWords, wordsOf } from "@/lib/translate";

export const maxDuration = 45;
const Body = z.object({ lang: z.enum(REGIONAL_LANGS as [string, ...string[]]) });

/**
 * POST /api/projects/[id]/translate { lang }: a copy of the owner's promo with its words in that language.
 * The original is only read, never written. The copy has no layout yet: the studio lays it out in the script's
 * own fonts when it opens, and saves that.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const o = checkOrigin(req); if (o) return o;
  if (!aiOn()) return aiOff();
  const { id } = await params;
  const a = await getActor(); if (!a) return notFound();
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return bad("invalid");
  const lang = p.data.lang as keyof typeof REGIONAL;
  const rl = await rateLimit("write:" + a.id, 60, 60); if (rl) return rl;
  const src = await db.query<{ doc: DocIn }>("select doc from projects where id = $1 and owner_id = $2 and deleted_at is null", [id, a.id]);
  if (!src[0]) return notFound();
  const doc = src[0].doc;
  if (doc.brief.lang === lang) return json({ error: "same_lang", message: `Ye pehle se ${REGIONAL[lang].native} mein hai` }, 409);
  const items = wordsOf(doc);
  if (!items.name && !items.oneLiner) return json({ error: "empty", message: "Pehle parchi bharo, phir bhasha badlo" }, 409);
  const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from projects where owner_id = $1 and deleted_at is null", [a.id]);
  if (n >= LIMITS[a.kind]) return json({ error: "limit", message: a.kind === "guest" ? "10 dukaan ho gayi. Account bana lo, 100 tak bana sakte ho." : "100 dukaan ki hadd" }, 403);

  const use = await takeUse("translate", a); if (!use.ok) return use.res;
  let words: Record<string, string>;
  try {
    words = await translateWords(items, lang);
  } catch {
    await use.release();
    return json({ error: "ai_failed", message: "Abhi anuvaad nahi ho paaya. Thodi der mein phir try karo." }, 502);
  }
  const parsed = DocSchema.safeParse(translatedDoc(doc, lang, words));
  if (!parsed.success) {
    await use.release();
    if (parsed.error.issues.some((i) => i.message === "doc_too_big")) return tooBig();
    return json({ error: "invalid_copy", message: "Is bhasha ki nakal nahi ban paayi" }, 422);
  }
  const copy = parsed.data;
  const nid = newProjectId();
  const m = rowMeta(copy);
  const title = titleOf(copy);
  try {
    await db.tx(async (q) => {
      await q.query(
        `insert into projects (id, owner_id, title, doc, style, aspect, length_sec, renderer_version, schema_version, remix_of)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [nid, a.id, title, JSON.stringify(copy), m.style, m.aspect, m.length_sec, m.renderer_version, m.schema_version, id],
      );
      await q.query("insert into project_revisions (project_id, version, doc) values ($1, 1, $2)", [nid, JSON.stringify(copy)]);
    });
  } catch (e) {
    await use.release();
    if (isCheckViolation(e)) return tooBig();
    throw e;
  }
  return json({ id: nid, version: 1, title, lang }, 201);
}
