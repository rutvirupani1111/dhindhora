import { getActor } from "@/lib/auth";
import { db } from "@/lib/db";
import { actorOrGuest, bad, checkOrigin, ipKey, isCheckViolation, json, rateLimit, tooBig } from "@/lib/http";
import { LIMITS, newProjectId, rowMeta, titleOf } from "@/lib/projects";
import { CreateSchema } from "@/lib/schema";

export async function GET(req: Request) {
  const a = await getActor();
  if (!a) return json({ items: [], next: null });
  // opening the list counts as a visit: a guest's drafts expire only after 90 days without one
  await db.query("update users set last_seen_at = now() where id = $1 and (last_seen_at is null or last_seen_at < now() - interval '1 hour')", [a.id]);
  const url = new URL(req.url);
  const deleted = url.searchParams.get("deleted") === "1";
  const cursor = url.searchParams.get("cursor");
  // a cursor is the updated_at of the last row seen; anything else is a bad request, not a server error
  if (cursor !== null && (!/^\d{4}-\d{2}-\d{2}T[0-9:.]+(Z|[+-]\d{2}:?\d{2})?$/.test(cursor) || Number.isNaN(Date.parse(cursor)))) return bad("bad_cursor");
  const rows = await db.query(
    `select id, title, style, aspect, length_sec, status, visibility, version, published_version, updated_at, deleted_at,
            doc->'scenes'->0 as cover_scene, doc->'brief'->'colors' as colors, doc->'brief'->'name' as name, doc->>'seed' as seed
       from projects
      where owner_id = $1 and ${deleted ? "deleted_at is not null and deleted_at > now() - interval '30 days'" : "deleted_at is null"}
        and ($2::timestamptz is null or updated_at < $2::timestamptz)
      order by updated_at desc limit 25`,
    [a.id, cursor],
  );
  const more = rows.length > 24;
  const items = rows.slice(0, 24);
  return json({ items, next: more ? items[items.length - 1].updated_at : null });
}

export async function POST(req: Request) {
  const o = checkOrigin(req); if (o) return o;
  const p = CreateSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) {
    if (p.error.issues.some((i) => i.message === "doc_too_big")) return tooBig();
    return bad("invalid_doc", { issues: p.error.issues.slice(0, 5) });
  }
  const ipRl = await rateLimit("create:ip:" + ipKey(req), 30, 3600); if (ipRl) return ipRl;
  const g = await actorOrGuest(req); if (!g.ok) return g.res;
  const actor = g.actor;
  const rl = await rateLimit("write:" + actor.id, 60, 60); if (rl) return rl;
  const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from projects where owner_id = $1 and deleted_at is null", [actor.id]);
  if (n >= LIMITS[actor.kind]) return json({ error: "limit", message: actor.kind === "guest" ? "You have 10 videos, the most without an account. Create a free account to make up to 100." : "You have 100 videos, the most one account can keep." }, 403);
  const m = rowMeta(p.data.doc);
  // The server names every shop. The id the phone sends is only its draft key, so nobody can pick a link that
  // looks like someone else's (/v/AmulOffer1); the studio moves its copy to the id returned here.
  let id = "";
  try {
    for (let i = 0; i < 4 && !id; i++) {
      const nid = newProjectId();
      const r = await db.query<{ version: number }>(
        `insert into projects (id, owner_id, title, doc, style, aspect, length_sec, renderer_version, schema_version)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict (id) do nothing returning version`,
        [nid, actor.id, titleOf(p.data.doc), JSON.stringify(p.data.doc), m.style, m.aspect, m.length_sec, m.renderer_version, m.schema_version],
      );
      if (r[0]) id = nid;
    }
    if (!id) return json({ error: "busy", message: "Could not save just now. Please try again." }, 503);
    await db.query("insert into project_revisions (project_id, version, doc) values ($1, 1, $2)", [id, JSON.stringify(p.data.doc)]);
  } catch (e) {
    if (isCheckViolation(e)) return tooBig();
    throw e;
  }
  return json({ id, draft: p.data.id, version: 1, owner: actor.id }, 201);
}
