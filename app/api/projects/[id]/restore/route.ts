import { revalidatePath } from "next/cache";
import { getActor } from "@/lib/auth";
import { db } from "@/lib/db";
import { checkOrigin, json, notFound } from "@/lib/http";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const o = checkOrigin(req, "none"); if (o) return o;
  const { id } = await params;
  const a = await getActor(); if (!a) return notFound();
  const removed = await db.query("select 1 from projects where id = $1 and owner_id = $2 and moderation = 'removed'", [id, a.id]);
  if (removed[0]) {
    return json({ error: "removed", message: "This video was removed after a report, so it cannot be restored." }, 409);
  }
  const r = await db.query("update projects set deleted_at = null, updated_at = now() where id = $1 and owner_id = $2 and deleted_at > now() - interval '30 days' and moderation is null returning id", [id, a.id]);
  if (!r[0]) return notFound();
  revalidatePath(`/v/${id}`); revalidatePath(`/v/${id}/data.json`);
  return json({ ok: true });
}
