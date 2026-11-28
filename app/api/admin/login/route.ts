import { z } from "zod";
import { ADMIN_COOKIE, checkAdminKey, startAdmin } from "@/lib/auth";
import { checkOrigin, ipKey, json, rateLimit } from "@/lib/http";
import { cookies } from "next/headers";

const Body = z.object({ key: z.string().min(1).max(200) });

/** Opens the review desk for 12 hours with the ADMIN_TOKEN key. Five tries an hour per network. */
export async function POST(req: Request) {
  const o = checkOrigin(req); if (o) return o;
  const rl = await rateLimit("admin:ip:" + ipKey(req), 5, 3600); if (rl) return rl;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success || !checkAdminKey(p.data.key)) return json({ error: "wrong", message: "Chaabi galat hai" }, 401);
  await startAdmin();
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  const o = checkOrigin(req, "none"); if (o) return o;
  (await cookies()).delete(ADMIN_COOKIE);
  return json({ ok: true });
}
