import { revalidatePath, revalidateTag } from "next/cache";
import { getActor } from "@/lib/auth";
import { db } from "@/lib/db";
import { bad, checkOrigin, ipKey, json, notFound, rateLimit } from "@/lib/http";
import { ReportSchema } from "@/lib/schema";

/** How many different networks, each with a trusted reporter, it takes to pull a public video before review. */
const AUTO_HIDE_NETWORKS = 3;

/**
 * A report puts the link in the review queue at /admin/reports. Reporters are counted by network (hashed IP), never by
 * guest id, because anyone can mint guests. A shop's unlisted link is never pulled by reports alone: a stranger could
 * otherwise kill a rival's WhatsApp link. Only a public video in the gallery is hidden early, and only when three
 * networks report it from a member account or a cookie at least an hour old. The owner sees the review in the press.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const o = checkOrigin(req); if (o) return o;
  const { id } = await params;
  const ip = ipKey(req);
  const rl = await rateLimit("report:ip:" + ip, 5, 3600); if (rl) return rl;
  const p = ReportSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return bad("invalid");
  const a = await getActor();
  const rows = await db.query<{ visibility: string; owner_id: string }>(
    "select visibility, owner_id from projects where id = $1 and visibility in ('unlisted','public') and deleted_at is null and hidden_at is null",
    [id],
  );
  if (!rows[0]) return notFound();
  if (a && rows[0].owner_id === a.id) return json({ error: "own", message: "Ye aapki apni dukaan hai" }, 400);
  const trusted = a
    ? !!(await db.query<{ ok: boolean }>("select (kind = 'member' or created_at < now() - interval '1 hour') as ok from users where id = $1", [a.id]))[0]?.ok
    : false;
  const ins = await db.query(
    "insert into reports (project_id, reporter_key, reason, note, trusted, actor_id) values ($1, $2, $3, $4, $5, $6) on conflict do nothing returning id",
    [id, ip, p.data.reason, p.data.note || null, trusted, a?.id || null],
  );
  if (!ins[0]) return json({ error: "already_reported" }, 409);
  if (rows[0].visibility === "public") {
    const [{ n }] = await db.query<{ n: number }>(
      "select count(distinct reporter_key)::int as n from reports where project_id = $1 and resolved_at is null and trusted",
      [id],
    );
    if (n >= AUTO_HIDE_NETWORKS) {
      await db.query("update projects set hidden_at = now() where id = $1 and hidden_at is null", [id]);
      revalidatePath(`/v/${id}`); revalidatePath(`/v/${id}/data.json`); revalidateTag("demos", { expire: 0 });
    }
  }
  return json({ ok: true, queued: true });
}
