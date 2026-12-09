import { db } from "@/lib/db";

/** Daily sweep. Every delete runs in batches of 1,000 rows until none remain. */
async function batched(sql: string) {
  let total = 0;
  for (let i = 0; i < 200; i++) {
    const r = await db.query(sql);
    total += r.length;
    if (r.length < 1000) break;
  }
  return total;
}

export async function GET(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return new Response("unauthorized", { status: 401 });
  // a guest's unpublished drafts go to Deleted (restorable for 30 days) once the guest has not visited for 90 days;
  // the home page tells guests this rule up front. Published links and accounts are never touched here.
  const expired = await batched(
    `update projects set deleted_at = now() where id in (select p.id from projects p join users u on u.id = p.owner_id
       where u.kind = 'guest' and p.deleted_at is null and p.published_doc is null and p.updated_at < now() - interval '90 days'
         and coalesce(u.last_seen_at, u.created_at) < now() - interval '90 days' limit 1000) returning id`,
  );
  const projects = await batched(
    "delete from projects where id in (select id from projects where deleted_at < now() - interval '30 days' limit 1000) returning id",
  );
  // a logo or product photo stays while any live project, draft or published copy, still points at it
  const logos = await batched(
    `delete from logos where hash in (select l.hash from logos l where l.created_at < now() - interval '7 days'
       and not exists (select 1 from projects p where p.deleted_at is null and (
             p.doc->'brief'->'logo'->>'hash' = l.hash or p.published_doc->'brief'->'logo'->>'hash' = l.hash
          or exists (select 1 from jsonb_array_elements(coalesce(p.doc->'brief'->'photos', '[]'::jsonb)) e where e->>'hash' = l.hash)
          or exists (select 1 from jsonb_array_elements(coalesce(p.published_doc->'brief'->'photos', '[]'::jsonb)) e where e->>'hash' = l.hash)))
       limit 1000) returning hash`,
  );
  const guests = await batched(
    `delete from users where id in (select u.id from users u where u.kind = 'guest' and u.created_at < now() - interval '30 days'
       and not exists (select 1 from projects p where p.owner_id = u.id) limit 1000) returning id`,
  );
  const buckets = await batched("delete from rate_buckets where key in (select key from rate_buckets where updated_at < now() - interval '1 day' limit 1000) returning key");
  const sessions = await batched("delete from sessions where token_hash in (select token_hash from sessions where expires_at < now() limit 1000) returning token_hash");
  const remixes = await batched("delete from remix_log where (source_id, ip_key) in (select source_id, ip_key from remix_log where created_at < now() - interval '90 days' limit 1000) returning source_id");
  // the voice and translate counters only matter for today
  const aiDays = await batched("delete from ai_usage where (key, day) in (select key, day from ai_usage where day < current_date - 2 limit 1000) returning key");
  // the free Neon plan holds 0.5 GB: say so in the cron log well before it fills
  const [{ bytes }] = await db.query<{ bytes: string }>("select pg_database_size(current_database())::text as bytes");
  const mb = Math.round(Number(bytes) / 1048576);
  if (mb > 350) console.warn(`dhindhora: database is ${mb} MB of the 512 MB free plan`);
  return Response.json({ expired, projects, logos, guests, buckets, sessions, remixes, ai_days: aiDays, db_mb: mb });
}
