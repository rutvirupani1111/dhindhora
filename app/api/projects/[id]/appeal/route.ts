import { getActor } from "@/lib/auth";
import { db } from "@/lib/db";
import { checkOrigin, json, notFound, rateLimit } from "@/lib/http";

/** "Dobara jaanch karo": the owner of a link hidden after reports asks a person to look at it again. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const o = checkOrigin(req, "none"); if (o) return o;
  const { id } = await params;
  const a = await getActor(); if (!a) return notFound();
  const rl = await rateLimit("appeal:" + a.id, 3, 86400); if (rl) return rl;
  const r = await db.query<{ appealed_at: string }>(
    "update projects set appealed_at = now() where id = $1 and owner_id = $2 and deleted_at is null and hidden_at is not null returning appealed_at",
    [id, a.id],
  );
  if (!r[0]) {
    const own = await db.query("select 1 from projects where id = $1 and owner_id = $2 and deleted_at is null", [id, a.id]);
    return own[0] ? json({ error: "not_hidden", message: "Link chalu hai, jaanch ki zaroorat nahi" }, 409) : notFound();
  }
  return json({ ok: true, appealed_at: r[0].appealed_at });
}
