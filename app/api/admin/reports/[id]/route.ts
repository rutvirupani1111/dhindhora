import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { getActor, isAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { checkOrigin, json, notFound } from "@/lib/http";

const Body = z.object({ action: z.enum(["kept", "hidden", "deleted", "feature", "unfeature", "reopen", "stay_closed"]) });

/**
 * Resolve a report (id = report id); or, with id = project id: toggle featured, reopen a hidden link after the owner
 * asked (reopen), or answer that it stays closed (stay_closed). Admins only.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const o = checkOrigin(req); if (o) return o;
  const a = await getActor();
  if (!(await isAdmin(a))) return notFound();
  const { id } = await params;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return json({ error: "invalid" }, 400);
  const act = p.data.action;
  if (act === "feature" || act === "unfeature") {
    await db.query("update projects set featured = $2 where id = $1", [id, act === "feature"]);
    // the home page keeps its examples for an hour; a moderator's change shows there at once
    revalidateTag("demos", { expire: 0 });
    return json({ ok: true });
  }
  if (act === "reopen" || act === "stay_closed") {
    if (act === "reopen") {
      await db.query("update reports set resolved_at = now(), resolution = 'kept' where project_id = $1 and resolved_at is null", [id]);
      await db.query("update projects set hidden_at = null, appealed_at = null where id = $1", [id]);
    } else await db.query("update projects set appealed_at = null where id = $1", [id]);
    revalidatePath(`/v/${id}`); revalidatePath(`/v/${id}/data.json`); revalidateTag("demos", { expire: 0 });
    return json({ ok: true });
  }
  const rep = await db.query<{ project_id: string }>("select project_id from reports where id = $1", [Number(id)]);
  if (!rep[0]) return notFound();
  const pid = rep[0].project_id;
  await db.query("update reports set resolved_at = now(), resolution = $2 where project_id = $1 and resolved_at is null", [pid, act]);
  if (act === "kept") await db.query("update projects set hidden_at = null, appealed_at = null where id = $1", [pid]);
  if (act === "hidden") await db.query("update projects set hidden_at = coalesce(hidden_at, now()) where id = $1", [pid]);
  // removed by a moderator: the link closes, the published copy is dropped, and restore refuses it for good
  if (act === "deleted") {
    await db.query(
      `update projects set deleted_at = coalesce(deleted_at, now()), hidden_at = coalesce(hidden_at, now()), moderated_at = now(),
              moderation = 'removed', published_doc = null, visibility = 'private' where id = $1`,
      [pid],
    );
  }
  revalidatePath(`/v/${pid}`); revalidatePath(`/v/${pid}/data.json`); revalidatePath(`/api/og/${pid}`); revalidateTag("demos", { expire: 0 });
  return json({ ok: true });
}
